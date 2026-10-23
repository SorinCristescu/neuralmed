import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  cabinetTelephony,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { formatAppTime } from "@/lib/datetime";
import { isDemo, simulatedId } from "@/lib/demo/mode";
import { serviceEnabled } from "@/features/platform/serviceSwitches";
import { canonicalPhone } from "@/lib/phone";
import { readMessageSubject } from "@/features/patients/server/messageSubject";

// Outbound WhatsApp (TASK-052, FR-019). All business-initiated copy here is
// FIXED templates — reminders and confirmations are never model-generated.
// Twilio REST via fetch (no SDK: one endpoint, basic auth, form body).
//
// ponytail: prod WhatsApp requires Twilio-APPROVED content templates for
// business-initiated sends outside the 24h window; the sandbox accepts
// plain bodies. When the approved templates exist, route these sends
// through their ContentSid via env — the copy below is the template text.

export type OutboundTransport = (input: {
  from: string; // practice sender, E.164 (no whatsapp: prefix)
  to: string; // patient phone, E.164
  body: string;
  /** Twilio-approved content template. When present the send goes out as
   *  ContentSid + variables (deliverable OUTSIDE the 24h window); `body`
   *  stays the human-readable equivalent, mirrored into the thread. */
  template?: { contentSid: string; variables: Record<string, string> };
  /** Delivery-status webhook URL (IDs-only query params, never PHI). */
  statusCallback?: string;
}) => Promise<{ sid: string } | { skipped: true } | { windowClosed: true }>;

// Approved WhatsApp content templates, mapped from env so registering one
// with Meta/Twilio is a config change, not a deploy:
//   WHATSAPP_TEMPLATE_APPT_CREATED=HX…, WHATSAPP_TEMPLATE_REMINDER_T24=HX…,
//   WHATSAPP_TEMPLATE_REMINDER_T2=HX…, WHATSAPP_TEMPLATE_FORM_INVITATION=HX…
// Unset → the send falls back to a freeform Body (works in the sandbox and
// inside the 24h window; rejected with 63016 outside it, where it queues).
export type TemplateName =
  | "appt_created"
  | "reminder_t24"
  | "reminder_t2"
  | "form_invitation";

export function contentTemplateSid(name: TemplateName): string | null {
  return process.env[`WHATSAPP_TEMPLATE_${name.toUpperCase()}`] || null;
}

// Twilio's WhatsApp "outside the 24h customer-service window" rejection.
const TWILIO_WINDOW_CLOSED_CODE = 63016;

// Rejections that will NEVER succeed on a retry: the From is not a WhatsApp
// sender (63007), or the To is not a valid number (21211). These are
// configuration faults, not transient ones. They are reported as `skipped`
// so the reminder cron leaves its claim stamp in place — a permanent error
// retried every 15 minutes is how one misconfigured practice generates
// thousands of Twilio alerts and hides the real failures.
const TWILIO_PERMANENT_CODES = new Set([63007, 21211]);

export const sendTwilioWhatsApp: OutboundTransport = async (input) => {
  // Demo deployment: pretend it was sent (it shows in the conversation as
  // usual) but nothing leaves. docs/plans/cabinet-demo.md.
  if (isDemo()) return { sid: simulatedId("SM") };
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!accountSid || !authToken) {
    console.warn("[twilio] TWILIO_ACCOUNT_SID/AUTH_TOKEN unset — outbound skipped");
    return { skipped: true };
  }
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        From: `whatsapp:${input.from}`,
        To: `whatsapp:${input.to}`,
        ...(input.template
          ? {
              ContentSid: input.template.contentSid,
              ContentVariables: JSON.stringify(input.template.variables),
            }
          : { Body: input.body }),
        ...(input.statusCallback ? { StatusCallback: input.statusCallback } : {}),
      }),
    },
  );
  if (!res.ok) {
    // Only the numeric error code is read from the body — Twilio error
    // messages can echo message content (PHI stays out of logs/throws).
    const code = await res
      .json()
      .then((body: { code?: number }) => body.code)
      .catch(() => undefined);
    if (code === TWILIO_WINDOW_CLOSED_CODE) return { windowClosed: true };
    if (code !== undefined && TWILIO_PERMANENT_CODES.has(code)) {
      console.error(
        `[twilio] permanent send failure ${code} from ${input.from} — not retrying. ` +
          "Check cabinet_telephony.whatsapp_sender_id is a registered WhatsApp sender.",
      );
      return { skipped: true };
    }
    throw new Error(`[twilio] send failed: HTTP ${res.status}`);
  }
  const data = (await res.json()) as { sid: string };
  return { sid: data.sid };
};

// Mirror a SENT outbound message into the conversation thread (creating the
// thread if the patient has none yet — reminders reach phones that never
// wrote in). Skipped sends are not mirrored: the thread shows what the
// patient actually received.
async function appendOutboundToThread(input: {
  practiceId: string;
  patientPhone: string;
  body: string;
  twilioSid?: string;
}): Promise<void> {
  const message = input.twilioSid
    ? sql`jsonb_build_object('role', 'agent', 'body', ${input.body}::text, 'ts', now(), 'twilioSid', ${input.twilioSid}::text)`
    : sql`jsonb_build_object('role', 'agent', 'body', ${input.body}::text, 'ts', now())`;
  await runWithAuditedSystemContext(
    input.practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        insert into tier2.conversations
          (practice_id, patient_phone, channel, messages, last_message_at)
        values (${input.practiceId}, ${input.patientPhone}, 'whatsapp',
                jsonb_build_array(${message}), now())
        on conflict on constraint conversations_thread_unique do update
          set messages = tier2.conversations.messages || ${message},
              last_message_at = now()
      `),
  );
}

// 24h-window queue (TASK-077, PRD § Edge Cases — Reception: "free-form
// queued until window reopens"). Twilio rejects business-initiated
// free-form sends outside the customer-service window; instead of dropping
// or retry-storming, the message is queued on the conversation's state and
// flushed the moment the patient writes again (window reopened). Capped —
// a patient silent for weeks should get the freshest messages, not a flood.
const OUTBOUND_QUEUE_CAP = 20;

async function queueOutboundMessage(input: {
  practiceId: string;
  patientPhone: string;
  body: string;
}): Promise<void> {
  const entry = sql`jsonb_build_object('body', ${input.body}::text, 'ts', now())`;
  await runWithAuditedSystemContext(
    input.practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        insert into tier2.conversations
          (practice_id, patient_phone, channel, messages, state, last_message_at)
        values (${input.practiceId}, ${input.patientPhone}, 'whatsapp',
                '[]'::jsonb, jsonb_build_object('outboundQueue', jsonb_build_array(${entry})),
                now())
        on conflict on constraint conversations_thread_unique do update
          set state = jsonb_set(
            coalesce(tier2.conversations.state, '{}'::jsonb),
            '{outboundQueue}',
            (
              -- Keep the NEWEST entries when over cap, stored oldest-first.
              select coalesce(jsonb_agg(e order by e->>'ts' asc), '[]'::jsonb)
              from (
                select e from jsonb_array_elements(
                  coalesce(tier2.conversations.state->'outboundQueue', '[]'::jsonb)
                  || jsonb_build_array(${entry})
                ) as q(e)
                order by q.e->>'ts' desc
                limit ${OUTBOUND_QUEUE_CAP}
              ) trimmed(e)
            )
          )
      `),
  );
}

// Claim-first flush: ONE statement removes the queue and returns it, so a
// Twilio retry storm (duplicate inbound webhooks) can never double-send.
// Called from the inbound webhook — an inbound message is precisely what
// reopens the 24h window. (RETURNING sees post-update values, so the old
// queue is captured through a FROM-clause self-join snapshot.)
export async function flushQueuedOutbound(
  input: { practiceId: string; fromNumber: string; patientPhone: string },
  transport: OutboundTransport = sendTwilioWhatsApp,
): Promise<{ sent: number }> {
  const claimed = await runWithAuditedSystemContext(
    input.practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.conversations c
        set state = c.state - 'outboundQueue'
        from tier2.conversations prev
        where prev.id = c.id
          and c.practice_id = ${input.practiceId}
          and c.patient_phone = ${input.patientPhone}
          and c.channel = 'whatsapp'
          and jsonb_array_length(coalesce(c.state->'outboundQueue', '[]'::jsonb)) > 0
        returning prev.state->'outboundQueue' as queue
      `)) as unknown as { queue: { body?: unknown; ts?: unknown }[] }[],
  );
  const queue = (claimed[0]?.queue ?? []).filter(
    (entry): entry is { body: string; ts: string } =>
      typeof entry.body === "string",
  );
  if (queue.length === 0) return { sent: 0 };

  // Oldest first — the thread should read in the order the practice wrote.
  queue.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));

  let sent = 0;
  for (let i = 0; i < queue.length; i++) {
    let delivered = false;
    try {
      const result = await transport({
        from: input.fromNumber,
        to: input.patientPhone,
        body: queue[i].body,
      });
      if ("sid" in result) {
        await appendOutboundToThread({
          practiceId: input.practiceId,
          patientPhone: input.patientPhone,
          body: queue[i].body,
          twilioSid: result.sid,
        });
        sent++;
        delivered = true;
      }
    } catch (err) {
      console.error(
        `[reception] queued-outbound flush failed for practice ${input.practiceId}:`,
        err instanceof Error ? err.message : err,
      );
    }
    if (!delivered) {
      // Transport failure or window somehow still closed: put THIS message
      // and everything after it back — order preserved for the next flush.
      for (const remaining of queue.slice(i)) {
        await queueOutboundMessage({
          practiceId: input.practiceId,
          patientPhone: input.patientPhone,
          body: remaining.body,
        });
      }
      break;
    }
  }
  return { sent };
}

/** Has this patient opted out of WhatsApp messages from this practice? */
export async function isOptedOut(
  practiceId: string,
  patientPhone: string,
): Promise<boolean> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.read", resourceTable: "tier2.conversations" },
    async (tx) =>
      (await tx.execute(sql`
        select coalesce((state->>'optedOut')::boolean, false) as opted_out
        from tier2.conversations
        where practice_id = ${practiceId}
          and patient_phone = ${patientPhone}
          and channel = 'whatsapp'
        limit 1
      `)) as unknown as { opted_out: boolean }[],
  );
  return rows[0]?.opted_out === true;
}

/** Flip the opt-out flag on the patient's WhatsApp thread. */
export async function setOptedOut(
  practiceId: string,
  patientPhone: string,
  optedOut: boolean,
): Promise<void> {
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        insert into tier2.conversations
          (practice_id, patient_phone, channel, messages, state, last_message_at)
        values (${practiceId}, ${patientPhone}, 'whatsapp', '[]'::jsonb,
                jsonb_build_object('optedOut', ${optedOut}::boolean), now())
        on conflict on constraint conversations_thread_unique do update
          set state = tier2.conversations.state ||
                jsonb_build_object('optedOut', ${optedOut}::boolean)
      `),
  );
}

// Send one fixed-copy message and mirror it into the thread. Returns true
// when the message reached (or is queued to reach) the patient: a closed
// 24h window queues the message for the next inbound instead of failing —
// callers (reminder/follow-up crons) must NOT retry a queued message.
export async function sendPracticeWhatsApp(
  input: {
    practiceId: string;
    fromNumber: string;
    patientPhone: string;
    body: string;
    template?: { name: TemplateName; variables: Record<string, string> };
    statusCallback?: string;
  },
  transport: OutboundTransport = sendTwilioWhatsApp,
): Promise<boolean> {
  // Platform → Clienți «WhatsApp» off (0103): nothing is sent or queued.
  // Every outbound WhatsApp from the app comes through here.
  if (!(await serviceEnabled(input.practiceId, "whatsapp"))) return false;
  // One phone format (lib/phone): a record still holding "07…" reaches
  // Twilio, the opt-out check and the queue as E.164.
  input = { ...input, patientPhone: canonicalPhone(input.patientPhone) };
  // STOP/OPRIRE opt-out (spec §15.3): a patient who unsubscribed gets
  // NOTHING further on this channel — not even a queued message. The flag
  // lives on the conversation thread (set by the inbound webhook).
  // ponytail: flag-on-thread, not a consents row — extending the consents
  // kind CHECK is a migration; do it when a compliance report needs to read
  // channel opt-ins from tier2.consents.
  if (await isOptedOut(input.practiceId, input.patientPhone)) return false;

  const sid = input.template ? contentTemplateSid(input.template.name) : null;
  const result = await transport({
    from: input.fromNumber,
    to: input.patientPhone,
    body: input.body,
    template:
      sid && input.template
        ? { contentSid: sid, variables: input.template.variables }
        : undefined,
    statusCallback: input.statusCallback,
  });
  if ("skipped" in result) return false;
  if ("windowClosed" in result) {
    await queueOutboundMessage({
      practiceId: input.practiceId,
      patientPhone: input.patientPhone,
      body: input.body,
    });
    return true;
  }
  await appendOutboundToThread({
    practiceId: input.practiceId,
    patientPhone: input.patientPhone,
    body: input.body,
    twilioSid: result.sid,
  });
  return true;
}

type AppointmentDetails = {
  practiceName: string;
  receptionPhone: string | null;
  physicianName: string;
  visitTypeName: string;
  startsAt: Date;
  /** A minor's first name (spec #1, D10): the message names the child. */
  forChild: string | null;
};

export async function appointmentDetails(
  practiceId: string,
  appointmentId: string,
): Promise<AppointmentDetails | null> {
  const [row] = await db1
    .select({
      practiceName: practices.name,
      // WhatsApp traffic must come from the cabinet's REGISTERED WhatsApp
      // sender — in the sandbox the shared sandbox number, in production the
      // cabinet's own E.164 once approved. No fallback to the voice number:
      // an unregistered From is Twilio error 63007, not a delivery.
      receptionPhone: cabinetTelephony.whatsappSenderId,
      physicianName: members.displayName,
      visitTypeName: visitTypes.name,
      startsAt: appointments.startsAt,
      patientRef: appointments.patientRef,
    })
    .from(appointments)
    .innerJoin(practices, eq(practices.id, appointments.practiceId))
    .leftJoin(
      cabinetTelephony,
      eq(cabinetTelephony.practiceId, appointments.practiceId),
    )
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.id, appointmentId),
        eq(appointments.practiceId, practiceId),
      ),
    );
  if (!row) return null;
  const { patientRef, ...details } = row;
  // Best effort: a failed read sends the message as it always was.
  const subject = await readMessageSubject(practiceId, patientRef).catch(() => null);
  return { ...details, forChild: subject?.child ?? null };
}

export function bookingConfirmationBody(d: {
  visitTypeName: string;
  physicianName: string;
  startsAt: Date;
  practiceName: string;
  intakeUrl?: string;
  /** A minor (spec #1, D10): the child's first name; the Aparținător reads it. */
  forChild?: string | null;
}): string {
  // Real pre-visit intake link when the visit type has a published intake
  // form (TASK-056); nothing promised otherwise.
  const intakeLine = d.intakeUrl
    ? `Completați formularul de pre-consultație înainte de vizită: ${d.intakeUrl} `
    : "";
  return (
    `Programarea ${d.forChild ? `pentru ${d.forChild}` : "dumneavoastră"} a fost confirmată: ${d.visitTypeName} cu ${d.physicianName}, ` +
    `${formatAppTime(d.startsAt, "EEEE, d MMMM yyyy, 'ora' HH:mm")}, la ${d.practiceName}. ` +
    intakeLine +
    `Pentru reprogramare sau anulare, scrieți-ne în acest chat.`
  );
}

// Deterministic booking confirmation (TASK-052), sent right after a
// successful `book` — separate from the agent's conversational reply.
// Best-effort: a confirmation failure must never unwind the booking.
export async function sendBookingConfirmation(
  input: { practiceId: string; appointmentId: string; patientPhone: string },
  transport: OutboundTransport = sendTwilioWhatsApp,
): Promise<boolean> {
  const details = await appointmentDetails(input.practiceId, input.appointmentId);
  if (!details?.receptionPhone) return false;
  // No legacy /intake link any more: the forms (consents and questionnaires,
  // the cabinet's own included) reach the patient through ONE invitation link
  // (send-invitations.ts), so the confirmation stays the appointment only.
  return sendPracticeWhatsApp(
    {
      practiceId: input.practiceId,
      fromNumber: details.receptionPhone,
      patientPhone: input.patientPhone,
      body: bookingConfirmationBody(details),
      // Approved-template path (spec §15.2). Variable order is the contract
      // with the registered template: 1 visit type, 2 physician, 3 when,
      // 4 practice name. Falls back to the freeform body when unregistered.
      template: {
        name: "appt_created",
        variables: {
          "1": details.visitTypeName,
          "2": details.physicianName,
          "3": formatAppTime(details.startsAt, "EEEE, d MMMM yyyy, 'ora' HH:mm"),
          "4": details.practiceName,
        },
      },
    },
    transport,
  );
}

// FR-019 reminder templates. "anulez" replies land in the same webhook and
// route through the reception agent's cancellation flow (TASK-051 lists the
// patient's upcoming appointments in its prompt).
export function reminderBody(
  kind: "t24" | "t2",
  d: {
    visitTypeName: string;
    physicianName: string;
    startsAt: Date;
    practiceName: string;
    // T-24h only: appended when the pre-visit intake is still unsubmitted —
    // one gentle nudge, never a blocker (US-012 edge).
    intakeUrl?: string;
    /** A minor (spec #1, D10): the child's first name; the Aparținător reads it. */
    forChild?: string | null;
  },
): string {
  const when = formatAppTime(d.startsAt, "EEEE, d MMMM, 'ora' HH:mm");
  const forWhom = d.forChild ? ` pentru ${d.forChild}` : "";
  if (kind === "t24") {
    const nudge = d.intakeUrl
      ? ` Dacă nu ați completat formularul de pre-consultație, îl găsiți aici: ${d.intakeUrl}`
      : "";
    return (
      `Vă reamintim programarea${forWhom} de la ${d.practiceName}: ${d.visitTypeName} cu ${d.physicianName}, ${when}. ` +
      `Dacă nu mai puteți ajunge, răspundeți la acest mesaj și vă reprogramăm sau anulăm.` +
      nudge
    );
  }
  return `Programarea ${d.forChild ? `pentru ${d.forChild}` : "dumneavoastră"} la ${d.practiceName} este astăzi: ${d.visitTypeName} cu ${d.physicianName}, ${when}. Vă așteptăm!`;
}
