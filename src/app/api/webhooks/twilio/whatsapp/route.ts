import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import {
  handleConfirmationReply,
  runReceptionAgent,
} from "@/features/reception/server/agent";
import {
  appendAgentMessage,
  bindFollowupResponse,
  recordInboundWhatsAppMessage,
} from "@/features/reception/server/conversation";
import { flushQueuedOutbound, setOptedOut } from "@/features/reception/server/messages";
import { handleReminderReply } from "@/features/reception/server/reconfirm";
import { serviceEnabled } from "@/features/platform/serviceSwitches";
import { inngest } from "@/inngest/client";
import {
  EMERGENCY_RESPONSE_RO,
  triageMessage,
  triageSettingsFrom,
} from "@/features/reception/triage";
import { canonicalPhone } from "@/lib/phone";
import { createSystemTask } from "@/features/tasks/server/tasks";
import { trackServer } from "@/lib/analytics-server";
import { reportOps } from "@/lib/observability/alerts";
import {
  resolveCabinetByNumber,
  resolveCabinetByWhatsAppSender,
} from "@/features/reception/server/telephony";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import {
  validateTwilioSignature,
  webhookUrlFromRequest,
} from "@/lib/messaging/twilio";

// Inbound WhatsApp webhook (TASK-049, PRD § API surface). Auth: Twilio
// request signature over the public URL + form params — validated before
// anything touches the DB, fail-closed when the auth token is unset. The
// practice is resolved from the `To` sender (tier1.practices.reception_phone
// — per-practice Twilio numbers, PRD Open Question 6); the message is then
// appended to its tier2 conversation thread, MessageSid-idempotent.
//
// Triage (TASK-050, FR-017) runs on EVERY inbound before anything else may
// consult an LLM: a deterministic keyword match freezes the conversation for
// the bot and replies with the templated 112 redirect — atomically with the
// message append. Non-urgent messages run one reception-agent turn
// (TASK-051) and reply with its text; frozen/handed-off threads stay silent.
// Message bodies are PHI: they are never logged here, only stored in tier2.

const paramsSchema = z.object({
  MessageSid: z.string().regex(/^(SM|MM)[0-9a-zA-Z]{32}$/),
  From: z.string().startsWith("whatsapp:"),
  To: z.string().startsWith("whatsapp:"),
  Body: z.string().default(""), // empty for media-only messages (media ignored for now)
});

// Replies are model text as of TASK-051 — escape for the TwiML text node.
function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function twiml(message?: string) {
  const inner = message ? `<Message>${escapeXml(message)}</Message>` : "";
  return new NextResponse(
    `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`,
    { status: 200, headers: { "Content-Type": "text/xml" } },
  );
}

export async function POST(request: NextRequest) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) {
    console.error("[twilio] TWILIO_AUTH_TOKEN unset — rejecting webhook");
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

  // Twilio posts application/x-www-form-urlencoded; the signature covers
  // EVERY param, so collect them all, not just the ones we parse.
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "bad body" }, { status: 400 });
  const params: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") params[key] = value;
  }

  const signature = request.headers.get("x-twilio-signature");
  if (
    !signature ||
    !validateTwilioSignature({
      url: webhookUrlFromRequest(request),
      params,
      signature,
      authToken,
    })
  ) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid params" }, { status: 400 });
  }
  const { MessageSid, From, To, Body } = parsed.data;

  // The receiving WhatsApp sender id → the cabinet that owns it. Resolves
  // only while AI reception is switched on (same reasoning as the voice
  // webhook). No ZRM gate here: WhatsApp carries no audio to ElevenLabs.
  const sender = canonicalPhone(To.slice("whatsapp:".length));
  const cabinet =
    (await resolveCabinetByWhatsAppSender(sender)) ??
    (await resolveCabinetByNumber(sender));
  const practice = cabinet
    ? await db1.query.practices.findFirst({
        where: eq(practices.id, cabinet.practiceId),
        columns: { id: true, settings: true },
      })
    : null;
  if (!practice) {
    // Signed by our account but sent to a number no practice owns — a
    // config error the founder should see in the Twilio debugger.
    console.error("[twilio] inbound WhatsApp for unknown sender number");
    return NextResponse.json({ error: "unknown number" }, { status: 404 });
  }

  // Platform → Clienți «WhatsApp» off (0103): no reply, no agent, no queued
  // flush — nothing goes back out through Twilio for this cabinet.
  if (!(await serviceEnabled(practice.id, "whatsapp"))) return twiml();

  // Deterministic triage BEFORE anything else (FR-017) — per-practice
  // keyword extensions and (confirmed) seeded removals come from practice
  // settings (TASK-083).
  const triageSettings = triageSettingsFrom(practice.settings);
  const triage = triageMessage(
    Body,
    triageSettings.extraKeywords,
    triageSettings.removedSeeded,
  );

  // Throwing here is fine: Twilio retries on 5xx and the write is
  // SID-idempotent, so a retry can never double-record.
  const recorded = await recordInboundWhatsAppMessage({
    practiceId: practice.id,
    patientPhone: canonicalPhone(From.slice("whatsapp:".length)),
    body: Body,
    twilioSid: MessageSid,
    triage: triage.urgent
      ? { matched: triage.matched, reply: EMERGENCY_RESPONSE_RO }
      : undefined,
  });

  // The 112 redirect is returned even on a duplicate SID: if Twilio is
  // retrying, the previous response may never have reached it — a repeated
  // emergency redirect is harmless, a missing one is not. The staff alert
  // task (TASK-053, high priority) is created once, on first delivery.
  if (triage.urgent) {
    if (!recorded.duplicate) {
      try {
        await createSystemTask({
          practiceId: practice.id,
          assigneeRole: "assistant",
          source: "urgency_triage",
          detail: {
            conversationId: recorded.conversationId,
            matched: triage.matched,
            patientPhone: canonicalPhone(From.slice("whatsapp:".length)),
          },
        });
      } catch (err) {
        console.error(
          "[reception] triage alert task creation failed:",
          err instanceof Error ? err.message : err,
        );
      }
      // IDs only — the matched keyword stays in tier2, never in PostHog.
      await trackServer("triage_escalated", {
        practiceId: practice.id,
        conversationId: recorded.conversationId,
      });
    }
    return twiml(EMERGENCY_RESPONSE_RO);
  }
  // Duplicate delivery of a normal message: never run a second agent turn.
  if (recorded.duplicate) return twiml();

  // STOP/OPRIRE opt-out (spec §15.3, Meta policy): deterministic, before the
  // agent — an unsubscribe is never a conversation. One confirmation, then
  // silence on this channel until START/RESTART. The patient can still WRITE
  // to us any time (inbound always answers); only practice-initiated sends
  // are suppressed (sendPracticeWhatsApp checks the flag).
  const bodyNormalized = Body.trim().toLowerCase();
  if (["stop", "oprire", "dezabonare", "unsubscribe"].includes(bodyNormalized)) {
    await setOptedOut(
      practice.id,
      canonicalPhone(From.slice("whatsapp:".length)),
      true,
    );
    return twiml(
      "Ați fost dezabonat de la mesajele cabinetului. Ne puteți scrie oricând " +
        "aici pentru programări. Pentru a reactiva notificările, răspundeți cu START.",
    );
  }
  if (["start", "restart", "reactivare"].includes(bodyNormalized)) {
    await setOptedOut(
      practice.id,
      canonicalPhone(From.slice("whatsapp:".length)),
      false,
    );
    return twiml("Notificările au fost reactivate. Vă mulțumim!");
  }

  // Deterministic commit gate — same rule as the voice channel: an explicit
  // yes/no on a pending staged action is decided by code, not the model.
  const confirmed = await handleConfirmationReply({
    practiceId: practice.id,
    conversationId: recorded.conversationId,
    patientPhone: canonicalPhone(From.slice("whatsapp:".length)),
    body: Body,
  });
  if (confirmed !== null) {
    await appendAgentMessage({
      practiceId: practice.id,
      conversationId: recorded.conversationId,
      body: confirmed,
    });
    return twiml(confirmed);
  }

  // 24h-window queue flush (TASK-077): this inbound message just reopened
  // the customer-service window — deliver anything queued while it was
  // closed. Claim-first inside, so a failure here only delays delivery.
  try {
    await flushQueuedOutbound({
      practiceId: practice.id,
      fromNumber: canonicalPhone(To.slice("whatsapp:".length)),
      patientPhone: canonicalPhone(From.slice("whatsapp:".length)),
    });
  } catch (err) {
    console.error(
      `[reception] queued-outbound flush errored for practice ${practice.id}:`,
      err instanceof Error ? err.message : err,
    );
  }

  // A «da» to a recent reminder confirms that appointment (#51), so the
  // no-show sweep leaves it alone. Decided by code, like the commit gate;
  // only when the reminder is what the patient is answering (checked inside).
  try {
    const reconfirmed = await handleReminderReply({
      practiceId: practice.id,
      conversationId: recorded.conversationId,
      patientPhone: canonicalPhone(From.slice("whatsapp:".length)),
      body: Body,
    });
    if (reconfirmed !== null) {
      await appendAgentMessage({
        practiceId: practice.id,
        conversationId: recorded.conversationId,
        body: reconfirmed,
      });
      return twiml(reconfirmed);
    }
  } catch (err) {
    // Not confirming is the safe failure: the message goes on to the agent.
    console.error(
      `[reception] reminder reply errored for practice ${practice.id}:`,
      err instanceof Error ? err.message : err,
    );
  }

  // Follow-up response routing (TASK-061, FR-022): if this patient has a live
  // follow-up, the reply belongs to it — log it and emit `followup.responded`
  // for classification (TASK-062), bypassing the reception agent. This path
  // creates no human task; TASK-062 decides escalation.
  try {
    const followup = await bindFollowupResponse({
      practiceId: practice.id,
      patientPhone: canonicalPhone(From.slice("whatsapp:".length)),
      body: Body,
    });
    if (followup.matched) {
      await inngest
        .send({
          name: "followup.responded",
          data: { followupId: followup.followupId, practiceId: practice.id },
        })
        .catch((err: unknown) =>
          console.error(
            `[followups] followup.responded emit failed for ${followup.followupId}:`,
            err instanceof Error ? err.message : err,
          ),
        );
      return twiml(
        "Vă mulțumim pentru răspuns. Medicul dumneavoastră a fost informat.",
      );
    }
  } catch (err) {
    // A follow-up routing failure must not drop the message into a Twilio
    // retry storm — fall through to the reception agent. No PHI in the log.
    console.error(
      `[followups] response routing errored for practice ${practice.id}:`,
      err instanceof Error ? err.message : err,
    );
  }

  // Reception agent turn (TASK-051). Synchronous TwiML reply.
  // ponytail: sync-only — a slow turn leans on Twilio's ~15s webhook
  // timeout; TASK-052's messages.ts (REST sending) adds ack-then-reply.
  try {
    const reply = await runReceptionAgent({
      practiceId: practice.id,
      conversationId: recorded.conversationId,
    });
    return twiml(reply ?? undefined);
  } catch (err) {
    // Inbound is already recorded; better a silent turn than a Twilio
    // retry storm. No message content in the log (PHI).
    console.error(
      `[reception] agent turn errored for conversation ${recorded.conversationId}:`,
      err instanceof Error ? err.message : err,
    );
    reportOps("webhook_error", { webhook: "twilio_whatsapp" });
    return twiml();
  }
}
