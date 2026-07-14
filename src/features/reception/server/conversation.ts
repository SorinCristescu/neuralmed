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
// pre-approved template. TASK-052 routes every outbound through this.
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

// Append an inbound patient message to its thread, creating the thread on
// first contact. SINGLE statement, replay-safe (PRD § Edge Cases — webhook
// replay): the ON CONFLICT update is guarded by `WHERE NOT messages @> sid`,
// so a redelivered MessageSid updates nothing and returns no row — that
// empty result IS the duplicate signal (TASK-051 must not run an agent turn
// on it). Concurrent deliveries serialize on the conflict row lock.
export async function recordInboundWhatsAppMessage(input: {
  practiceId: string;
  patientPhone: string; // normalized E.164 (whatsapp: prefix already stripped)
  body: string;
  twilioSid: string;
}): Promise<RecordInboundResult> {
  const sidProbe = JSON.stringify([{ twilioSid: input.twilioSid }]);
  const rows = await runWithAuditedSystemContext(
    input.practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    async (tx) =>
      (await tx.execute(sql`
        insert into tier2.conversations
          (practice_id, patient_phone, channel, messages, last_message_at)
        values (
          ${input.practiceId}, ${input.patientPhone}, 'whatsapp',
          jsonb_build_array(jsonb_build_object(
            'role', 'patient', 'body', ${input.body}::text,
            'ts', now(), 'twilioSid', ${input.twilioSid}::text
          )),
          now()
        )
        on conflict on constraint conversations_thread_unique do update
          set messages = tier2.conversations.messages || jsonb_build_object(
                'role', 'patient', 'body', ${input.body}::text,
                'ts', now(), 'twilioSid', ${input.twilioSid}::text
              ),
              last_message_at = now()
          where not tier2.conversations.messages @> ${sidProbe}::jsonb
        returning id
      `)) as unknown as { id: string }[],
  );
  return rows.length > 0
    ? { duplicate: false, conversationId: rows[0].id }
    : { duplicate: true };
}
