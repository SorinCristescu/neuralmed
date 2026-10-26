import type { FormStepState } from "@/features/reception/server/formStep";

import { sql } from "drizzle-orm";

import { runWithAuditedSystemContext } from "@/lib/db/session";

// Conversation state for Recepția AI calls (TASK-049/074, FR-016).
// One thread per (practice, patient phone, channel) — tier2.conversations,
// bodies PHI-treated. Writes run under the member-less SYSTEM context (the
// call acts for a practice, not a member); RLS on the table is
// practice-scoped only (0016). Only 'voice' threads are written now; old
// 'whatsapp' threads stay as history (ADR-0002).

export type ConversationMessage = {
  role: "patient" | "agent" | "staff";
  body: string;
  ts: string; // ISO timestamptz, stamped by the DB
  twilioSid?: string;
};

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
  // The staged calendar action awaiting the patient's yes/no. Persisted on
  // the THREAD because the stage → confirm → commit gate spans turns, and
  // tool results do not survive turn boundaries — without this the model
  // cannot know the stagedId when the "da" arrives, so it re-stages and
  // re-asks forever (live call, 2026-07-28). null summary = none pending.
  pendingStaged?: { id: string; summary: string; at: string } | null;
  // Actions committed in THIS call (newest last, at most 5). The model only
  // sees text history, never an earlier turn's tool calls, so without this a
  // booking committed on the patient's "da" (by code, no commit_action in
  // the model's view) looks like an unbacked claim and the model "corrects"
  // itself: "nu am făcut încă nicio programare" (lab, 2026-10-21).
  committed?: { summary: string; at: string }[];
  // Voice, new patient: the pre-consultation form step is open (how the
  // form link is sent). Cleared by set_form_delivery or a plain da/nu.
  formStep?: FormStepState | null;
  // A booking staged for someone else: who the patient is, beyond the name
  // in the tier1 read-back. Kept here (tier2) so a child's birth date never
  // lands in the staged_action payload. Applied when that stagedId commits.
  proxyDetails?: ProxyDetails | null;
  // The email the caller gave for a staged booking (ticket #76). Here, not
  // in the staged_action payload, for the same reason. Applied when that
  // stagedId commits.
  bookingEmail?: BookingEmail | null;
  /** Records an unverified returning-patient claim pointed at (setUnverifiedClaim). */
  unverifiedClaim?: string[];
  // Voice: a live transfer to a person is under way (transfer_to_human). The
  // whisper and the Dial-result webhooks read it by CallSid's thread.
  pendingTransfer?: { to: string; summary: string; at: string } | null;
};

export type LoadedConversation = {
  id: string;
  patientPhone: string;
  channel: "whatsapp" | "voice";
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
        select id, patient_phone, channel, messages, state
        from tier2.conversations where id = ${conversationId}
      `)) as unknown as {
        id: string;
        patient_phone: string;
        channel: "whatsapp" | "voice";
        messages: ConversationMessage[];
        state: ConversationState;
      }[],
  );
  if (rows.length === 0) return null;
  return {
    id: rows[0].id,
    patientPhone: rows[0].patient_phone,
    channel: rows[0].channel,
    messages: rows[0].messages,
    state: rows[0].state,
  };
}

/**
 * Record (or clear, with null) the staged action awaiting confirmation.
 * jsonb_set rather than || so an explicit null OVERWRITES a previous value.
 */
export async function setPendingStaged(
  practiceId: string,
  conversationId: string,
  pending: { id: string; summary: string } | null,
): Promise<void> {
  const value = pending
    ? JSON.stringify({ ...pending, at: new Date().toISOString() })
    : "null";
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
        set state = jsonb_set(coalesce(state, '{}'::jsonb),
                              '{pendingStaged}', ${value}::jsonb)
        where id = ${conversationId} and practice_id = ${practiceId}
      `),
  );
}

export type ProxyDetails = {
  stagedId: string;
  relation: string;
  dateOfBirth?: string;
  callerName?: string;
};

/**
 * A returning patient's claim (old number) that failed verification: the
 * records on that number whose name fits. A new record booked next in this
 * conversation is flagged Posibil duplicat against them (spec #1, D2.4).
 */
export async function setUnverifiedClaim(
  practiceId: string,
  conversationId: string,
  candidateIds: string[],
): Promise<void> {
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
        set state = jsonb_set(coalesce(state, '{}'::jsonb), '{unverifiedClaim}', ${JSON.stringify(candidateIds)}::jsonb)
        where id = ${conversationId} and practice_id = ${practiceId}
      `),
  );
}

export type BookingEmail = { stagedId: string; email: string };

export async function setBookingEmail(
  practiceId: string,
  conversationId: string,
  given: BookingEmail | null,
): Promise<void> {
  const value = given ? JSON.stringify(given) : "null";
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
        set state = jsonb_set(coalesce(state, '{}'::jsonb), '{bookingEmail}', ${value}::jsonb)
        where id = ${conversationId} and practice_id = ${practiceId}
      `),
  );
}

export async function setProxyDetails(
  practiceId: string,
  conversationId: string,
  details: ProxyDetails | null,
): Promise<void> {
  const value = details ? JSON.stringify(details) : "null";
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
        set state = jsonb_set(coalesce(state, '{}'::jsonb), '{proxyDetails}', ${value}::jsonb)
        where id = ${conversationId} and practice_id = ${practiceId}
      `),
  );
}

/** A staged action was committed: nothing is pending, and the model is told it is done. */
export async function recordCommitted(
  practiceId: string,
  conversationId: string,
  summary: string,
): Promise<void> {
  const entry = JSON.stringify([{ summary, at: new Date().toISOString() }]);
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
        set state = jsonb_set(
              jsonb_set(coalesce(state, '{}'::jsonb), '{pendingStaged}', 'null'::jsonb),
              '{committed}',
              (select coalesce(jsonb_agg(e order by n), '[]'::jsonb) from (
                 select e, n from jsonb_array_elements(
                   coalesce(state->'committed', '[]'::jsonb) || ${entry}::jsonb
                 ) with ordinality as t(e, n)
                 order by n desc limit 5
               ) last5)
            )
        where id = ${conversationId} and practice_id = ${practiceId}
      `),
  );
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

// Append a caller's utterance to the call's thread, creating the thread on
// first contact. SINGLE statement, replay-safe (PRD § Edge Cases — webhook
// replay): the ON CONFLICT update is guarded by `WHERE NOT messages @> sid`,
// so a replayed sid (CallSid#seq) updates nothing and returns no row — that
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
export async function recordInboundMessage(input: {
  practiceId: string;
  patientPhone: string; // normalized E.164
  body: string;
  /** CallSid#seq: the same utterance replayed is recorded once. */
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
          ${input.practiceId}, ${input.patientPhone}, 'voice',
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
