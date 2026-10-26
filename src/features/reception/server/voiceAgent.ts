import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import {
  type VoiceCallAction,
  handleConfirmationReply,
  runReceptionAgent,
} from "@/features/reception/server/agent";
import { endFormStepWithCall, handleFormStepReply } from "@/features/reception/server/formStep";
import {
  appendAgentMessage,
  recordInboundWhatsAppMessage,
} from "@/features/reception/server/conversation";
import { triageMessage, triageSettingsFrom } from "@/features/reception/triage";
import { createSystemTask } from "@/features/tasks/server/tasks";
import {
  currentSessionId,
  endReceptionSession,
  logReceptionSession,
} from "@/features/reception/server/sessionLog";
import type { runClaude } from "@/lib/ai/client";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony, practices } from "@/lib/db/tier1/schema";
import { emit, type ReceptionHooks } from "@/features/reception/server/trace";
import { readActiveReceptionConfig } from "@/features/reception/config/store";
import { renderOpeningLine, resolveReceptionConfig } from "@/features/reception/config/defaults";
import type { ReceptionConfig } from "@/features/reception/config/schema";
import { RECEPTION_TRANSFER_FAILED_RO } from "@/lib/ai/prompts/reception";

// Voice agent (TASK-074, FR-020): ONE reception implementation, three
// channels. Each utterance runs the SAME deterministic triage as WhatsApp
// (FR-017 — spoken 112 redirect + staff alert, thread frozen), persists into
// the caller's tier2.conversations thread (channel 'voice', sid = CallSid#seq
// so Twilio-level replays are idempotent), and then runs the SAME reception
// agent with a spoken-style system addendum. The relay never touches the DB —
// it calls these via /api/voice/turn.

export type VoiceCallContext = {
  practiceId: string;
  callSid: string;
  callerPhone: string; // normalized E.164
};

// Call start: ensure the voice thread exists with the transparency greeting
// already delivered (state.transparencySent), and return the opening line the
// relay speaks BEFORE any caller words are processed.
export async function openVoiceCall(
  ctx: VoiceCallContext,
  deps: { config?: ReceptionConfig; resume?: boolean } = {},
): Promise<{ opening: string; voiceId: string | null } | null> {
  const [practice] = await db1
    .select({
      name: practices.name,
      // What the cabinet calls ITSELF to patients on the phone. practices.name
      // is the internal record name ("Cabinet Dr. House"); greeting_name is the
      // name staff chose for callers to hear. Patient-facing copy uses the
      // latter wherever it is set — same rule in agent.ts for WhatsApp.
      greetingName: cabinetTelephony.greetingName,
      // The relay has no DB access, so the cabinet's reception voice can
      // only reach TTS by riding along with the opening line.
      receptionVoiceId: cabinetTelephony.agentVoiceId,
    })
    .from(practices)
    .leftJoin(cabinetTelephony, eq(cabinetTelephony.practiceId, practices.id))
    .where(eq(practices.id, ctx.practiceId));
  if (!practice) return null;

  // Configurare recepție: the active (or, in the lab, the given) opening
  // template; with no config it is exactly voiceOpeningLine().
  const config = resolveReceptionConfig(deps.config ?? (await readActiveReceptionConfig()));
  // A transfer nobody answered brings the caller back here (resume): no new
  // greeting, the same thread, and an offer to take a message instead.
  const opening = deps.resume
    ? RECEPTION_TRANSFER_FAILED_RO
    : renderOpeningLine(config, practice.greetingName ?? practice.name);
  // Every NEW call starts clean: a freeze, a failed-turn count or a pending
  // action from an earlier call must not silence or steer this one (a
  // handoff used to freeze the caller's number for good).
  const resetState = deps.resume
    ? sql`'{"pendingTransfer": null}'::jsonb`
    : sql`'{"transparencySent": true, "botFrozen": false, "failedTurns": 0, "pendingStaged": null, "pendingTransfer": null, "committed": [], "formStep": null, "proxyDetails": null}'::jsonb`;
  const openingMsg = sql`jsonb_build_array(jsonb_build_object(
    'role', 'agent', 'body', ${opening}::text, 'ts', now()
  ))`;
  await runWithAuditedSystemContext(
    ctx.practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        insert into tier2.conversations
          (practice_id, patient_phone, channel, messages, state, last_message_at)
        values (${ctx.practiceId}, ${ctx.callerPhone}, 'voice',
                ${openingMsg}, '{"transparencySent": true}'::jsonb, now())
        on conflict on constraint conversations_thread_unique do update
          set messages = tier2.conversations.messages || ${openingMsg},
              state = (tier2.conversations.state - 'triage' - 'handoff') || ${resetState},
              last_message_at = now()
      `),
  );
  // Non-PHI session row (tier1.reception_session) — the call becomes ONE
  // auditable session keyed by CallSid; the outcome is stamped later (commit,
  // handoff, triage) and closeVoiceCall marks abandonment. Best-effort: a
  // telemetry failure must never block answering the phone.
  try {
    await logReceptionSession({
      practiceId: ctx.practiceId,
      channel: "voice",
      fromPhone: ctx.callerPhone,
      channelRef: ctx.callSid,
    });
  } catch (err) {
    console.warn(
      "[voice] session log failed:",
      err instanceof Error ? err.message : err,
    );
  }
  return { opening, voiceId: practice.receptionVoiceId ?? null };
}

// Call end (Twilio stop): close the session row. A call that reached no
// outcome is recorded as abandoned; an outcome already stamped is kept. A
// form step still open can no longer take the email: «Lipsește emailul».
export async function closeVoiceCall(ctx: VoiceCallContext): Promise<void> {
  await endFormStepWithCall({ practiceId: ctx.practiceId, callerPhone: ctx.callerPhone }).catch((err: unknown) =>
    console.error("[voice] form step close failed:", err instanceof Error ? err.message : err),
  );
  await endReceptionSession({
    practiceId: ctx.practiceId,
    channel: "voice",
    channelRef: ctx.callSid,
  });
}

export type VoiceUtteranceResult = {
  reply: string | null; // what the relay speaks; null = stay silent
  urgent: boolean;
  /** After speaking the reply: hang up, or hand the call to a person. */
  action?: VoiceCallAction;
};

export async function handleVoiceUtterance(
  ctx: VoiceCallContext,
  input: { transcript: string; seq: number },
  deps: { runClaudeFn?: typeof runClaude; config?: ReceptionConfig } & ReceptionHooks = {},
): Promise<VoiceUtteranceResult> {
  const config = resolveReceptionConfig(deps.config ?? (await readActiveReceptionConfig()));
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { id: true, settings: true },
  });
  if (!practice) return { reply: null, urgent: false };

  // Deterministic triage on EVERY utterance (FR-017), per-practice keyword
  // extensions + confirmed removals included — identical to the WhatsApp
  // webhook (TASK-083).
  const triageSettings = triageSettingsFrom(practice.settings);
  const triage = triageMessage(
    input.transcript,
    triageSettings.extraKeywords,
    triageSettings.removedSeeded,
  );

  const recorded = await recordInboundWhatsAppMessage({
    practiceId: ctx.practiceId,
    patientPhone: ctx.callerPhone,
    body: input.transcript,
    twilioSid: `${ctx.callSid}#${input.seq}`,
    channel: "voice",
    triage: triage.urgent
      ? { matched: triage.matched, reply: config.phrases.emergency }
      : undefined,
  });

  if (triage.urgent) {
    emit(deps, { type: "guard", guard: "triage", detail: triage.matched });
    if (!recorded.duplicate) {
      try {
        await createSystemTask({
          practiceId: ctx.practiceId,
          assigneeRole: "assistant",
          source: "urgency_triage",
          detail: {
            conversationId: recorded.conversationId,
            matched: triage.matched,
            patientPhone: ctx.callerPhone,
            channel: "voice",
          },
        });
      } catch (err) {
        console.error(
          "[voice] triage alert task creation failed:",
          err instanceof Error ? err.message : err,
        );
      }
    }
    // Spoken 112 redirect — repeated on replays, like WhatsApp.
    try {
      await logReceptionSession({
        practiceId: ctx.practiceId,
        channel: "voice",
        fromPhone: ctx.callerPhone,
        channelRef: ctx.callSid,
        outcome: "escalated_urgent",
      });
    } catch {
      // telemetry only
    }
    // The 112 line is the last thing said: the call ends after it.
    return { reply: config.phrases.emergency, urgent: true, action: { type: "hangup" } };
  }
  if (recorded.duplicate) {
    emit(deps, { type: "guard", guard: "duplicate" });
    return { reply: null, urgent: false };
  }

  // Deterministic commit gate: an explicit yes/no on a pending staged action
  // is decided by CODE, never by the model (Invariant #3). Falls through on
  // anything ambiguous.
  const confirmed = await handleConfirmationReply({
    practiceId: ctx.practiceId,
    conversationId: recorded.conversationId,
    patientPhone: ctx.callerPhone,
    body: input.transcript,
  }, { ...deps, declineLine: config.phrases.decline });
  if (confirmed !== null) {
    await appendAgentMessage({
      practiceId: ctx.practiceId,
      conversationId: recorded.conversationId,
      body: confirmed,
    });
    return { reply: confirmed, urgent: false };
  }

  // New patient's form step: a plain da/nu to its own question is decided
  // in code too; anything else goes to the model with the step in its prompt.
  const formReply = await handleFormStepReply(
    { practiceId: ctx.practiceId, conversationId: recorded.conversationId, body: input.transcript },
    deps,
  );
  if (formReply !== null) {
    await appendAgentMessage({
      practiceId: ctx.practiceId,
      conversationId: recorded.conversationId,
      body: formReply,
    });
    return { reply: formReply, urgent: false };
  }

  // The open session id rides into the agent so staged actions carry it and
  // the commit can stamp the session outcome (booked/rescheduled/cancelled).
  const sessionId = await currentSessionId({
    practiceId: ctx.practiceId,
    channel: "voice",
    channelRef: ctx.callSid,
  }).catch(() => null);

  let action: VoiceCallAction | undefined;
  const reply = await runReceptionAgent(
    {
      practiceId: ctx.practiceId,
      conversationId: recorded.conversationId,
      sessionId,
    },
    {
      runClaudeFn: deps.runClaudeFn,
      systemExtra: config.voiceAddendum,
      config,
      trace: deps.trace,
      testMode: deps.testMode,
      mailbox: deps.mailbox,
      onCallAction: (a) => {
        action = a;
      },
    },
  );
  return { reply, urgent: false, action };
}

// The caller talked over the receptionist (barge-in): the last agent message
// keeps only the words that were heard, marked as cut, so the next model turn
// knows what the caller did NOT hear (e.g. the free times it was listing).
export const INTERRUPTED_MARK = " [întrerupt de pacient]";

export async function markLastReplyInterrupted(ctx: VoiceCallContext, heard: string): Promise<void> {
  const body = `${heard.trim()}${INTERRUPTED_MARK}`.trim();
  await runWithAuditedSystemContext(
    ctx.practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
           set messages = jsonb_set(messages, array[(jsonb_array_length(messages) - 1)::text, 'body'], to_jsonb(${body}::text))
         where practice_id = ${ctx.practiceId}
           and patient_phone = ${ctx.callerPhone}
           and channel = 'voice'
           and jsonb_array_length(messages) > 0
           and messages -> (jsonb_array_length(messages) - 1) ->> 'role' = 'agent'
      `),
  );
}
