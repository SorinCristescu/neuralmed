import { sql } from "drizzle-orm";

import { runWithAuditedSystemContext } from "@/lib/db/session";

// Conversation state for the WhatsApp reception channel (TASK-049, FR-016).
// One thread per (practice, patient phone, channel) — tier2.conversations,
// bodies PHI-treated. Writes run under the member-less SYSTEM context (the
// webhook acts for a practice, not a member); RLS on the table is
// practice-scoped only (0016).

export type ConversationMessage = {
  role: "patient" | "agent" | "staff";
  body: string;
  ts: string; // ISO timestamptz, stamped by the DB
  twilioSid?: string;
};

// Twilio WhatsApp 24-hour customer-service window (PRD § External deps):
// free-form outbound is allowed only within 24h of the LAST PATIENT message;
// everything else (reminders, follow-ups, re-engagement) must use a
// pre-approved template. NOT yet consulted by the send path — the sandbox
// accepts freeform bodies, so messages.ts sends those; the production
// ContentSid routing (required before GA, launch-checklist item) is what
// must gate on this helper.
export function outboundMessageKind(
  messages: ConversationMessage[],
  now: Date = new Date(),
): "freeform" | "template" {
  let lastInbound = -Infinity;
  for (const m of messages) {
    if (m.role !== "patient") continue;
    const t = Date.parse(m.ts);
    if (!Number.isNaN(t) && t > lastInbound) lastInbound = t;
  }
  const windowMs = 24 * 60 * 60 * 1000;
  return now.getTime() - lastInbound < windowMs ? "freeform" : "template";
}

export type RecordInboundResult =
  | { duplicate: false; conversationId: string }
  | { duplicate: true };

export type ConversationState = {
  botFrozen?: boolean;
  triage?: { matched: string; at: string };
  handoff?: { reason: string; at: string };
  failedTurns?: number;
  // FR-016: set when the deterministic transparency greeting was delivered;
  // no model turn runs on a thread without it.
  transparencySent?: boolean;
};

export type LoadedConversation = {
  id: string;
  patientPhone: string;
  messages: ConversationMessage[];
  state: ConversationState;
};

// Audited read of one thread for the agent turn (TASK-051).
export async function loadConversation(
  practiceId: string,
  conversationId: string,
): Promise<LoadedConversation | null> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    {
      action: "conversation.read",
      resourceTable: "tier2.conversations",
      resourceId: conversationId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id, patient_phone, messages, state
        from tier2.conversations where id = ${conversationId}
      `)) as unknown as {
        id: string;
        patient_phone: string;
        messages: ConversationMessage[];
        state: ConversationState;
      }[],
  );
  if (rows.length === 0) return null;
  return {
    id: rows[0].id,
    patientPhone: rows[0].patient_phone,
    messages: rows[0].messages,
    state: rows[0].state,
  };
}

// Append the agent's reply and merge state flags (failedTurns, handoff,
// botFrozen) in one statement. Guarded against a freeze that landed while
// the turn was in flight (phase-3 review): a thread frozen by triage/handoff
// after the agent loaded it must NOT receive the stale reply — the guard is
// in the UPDATE itself, so the check and the append are one atomic step.
// Returns false when the append was refused; the caller stays silent.
export async function appendAgentMessage(input: {
  practiceId: string;
  conversationId: string;
  body: string;
  stateDelta?: ConversationState;
}): Promise<boolean> {
  const delta = JSON.stringify(input.stateDelta ?? {});
  const rows = await runWithAuditedSystemContext(
    input.practiceId,
    {
      action: "conversation.write",
      resourceTable: "tier2.conversations",
      resourceId: input.conversationId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.conversations
        set messages = messages || jsonb_build_object(
              'role', 'agent', 'body', ${input.body}::text, 'ts', now()
            ),
            state = state || ${delta}::jsonb,
            last_message_at = now()
        where id = ${input.conversationId}
          and not coalesce((state->>'botFrozen')::boolean, false)
        returning id
      `)) as unknown as { id: string }[],
  );
  return rows.length > 0;
}

// Append an inbound patient message to its thread, creating the thread on
// first contact. SINGLE statement, replay-safe (PRD § Edge Cases — webhook
// replay): the ON CONFLICT update is guarded by `WHERE NOT messages @> sid`,
// so a redelivered MessageSid updates nothing and returns no row — that
// empty result IS the duplicate signal (TASK-051 must not run an agent turn
// on it). Concurrent deliveries serialize on the conflict row lock.
//
// `triage` (TASK-050, FR-017) is computed by the caller BEFORE this call
// (it is pure); when set, the templated agent reply and the bot freeze
// (state.botFrozen + state.triage) land in the SAME statement as the
// inbound append — a crash or retry can never record an urgent message
// without its freeze. Later non-urgent messages merge '{}' into state, so
// an existing freeze is never cleared by traffic (unfreezing is a staff
// action, out of scope here).
export async function recordInboundWhatsAppMessage(input: {
  practiceId: string;
  patientPhone: string; // normalized E.164 (whatsapp: prefix already stripped)
  body: string;
  twilioSid: string;
  triage?: { matched: string; reply: string };
}): Promise<RecordInboundResult> {
  const sidProbe = JSON.stringify([{ twilioSid: input.twilioSid }]);
  const patientMsg = sql`jsonb_build_object(
    'role', 'patient', 'body', ${input.body}::text,
    'ts', now(), 'twilioSid', ${input.twilioSid}::text
  )`;
  const newMessages = input.triage
    ? sql`jsonb_build_array(${patientMsg}, jsonb_build_object(
        'role', 'agent', 'body', ${input.triage.reply}::text, 'ts', now()
      ))`
    : sql`jsonb_build_array(${patientMsg})`;
  const stateDelta = input.triage
    ? sql`jsonb_build_object('botFrozen', true, 'triage', jsonb_build_object(
        'matched', ${input.triage.matched}::text, 'at', now()
      ))`
    : sql`'{}'::jsonb`;

  const rows = await runWithAuditedSystemContext(
    input.practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    async (tx) =>
      (await tx.execute(sql`
        insert into tier2.conversations
          (practice_id, patient_phone, channel, messages, state, last_message_at)
        values (
          ${input.practiceId}, ${input.patientPhone}, 'whatsapp',
          ${newMessages}, ${stateDelta}, now()
        )
        on conflict on constraint conversations_thread_unique do update
          set messages = tier2.conversations.messages || ${newMessages},
              state = tier2.conversations.state || ${stateDelta},
              last_message_at = now()
          where not tier2.conversations.messages @> ${sidProbe}::jsonb
        returning id
      `)) as unknown as { id: string }[],
  );
  return rows.length > 0
    ? { duplicate: false, conversationId: rows[0].id }
    : { duplicate: true };
}
