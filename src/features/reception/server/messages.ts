import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { createIntakeToken } from "@/features/intake/server/tokens";
import { intakeUrl } from "@/features/intake/url";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { formatAppTime } from "@/lib/datetime";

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
}) => Promise<{ sid: string } | { skipped: true }>;

export const sendTwilioWhatsApp: OutboundTransport = async (input) => {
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
        Body: input.body,
      }),
    },
  );
  if (!res.ok) {
    // Status only — response bodies can echo message content (PHI).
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

// Send one fixed-copy message and mirror it into the thread.
export async function sendPracticeWhatsApp(
  input: {
    practiceId: string;
    fromNumber: string;
    patientPhone: string;
    body: string;
  },
  transport: OutboundTransport = sendTwilioWhatsApp,
): Promise<boolean> {
  const result = await transport({
    from: input.fromNumber,
    to: input.patientPhone,
    body: input.body,
  });
  if ("skipped" in result) return false;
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
  whatsappNumber: string | null;
  physicianName: string;
  visitTypeName: string;
  startsAt: Date;
};

async function appointmentDetails(
  practiceId: string,
  appointmentId: string,
): Promise<AppointmentDetails | null> {
  const [row] = await db1
    .select({
      practiceName: practices.name,
      whatsappNumber: practices.whatsappNumber,
      physicianName: members.displayName,
      visitTypeName: visitTypes.name,
      startsAt: appointments.startsAt,
    })
    .from(appointments)
    .innerJoin(practices, eq(practices.id, appointments.practiceId))
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.id, appointmentId),
        eq(appointments.practiceId, practiceId),
      ),
    );
  return row ?? null;
}

export function bookingConfirmationBody(d: {
  visitTypeName: string;
  physicianName: string;
  startsAt: Date;
  practiceName: string;
  intakeUrl?: string;
}): string {
  // Real pre-visit intake link when the visit type has a published intake
  // form (TASK-056); nothing promised otherwise.
  const intakeLine = d.intakeUrl
    ? `Completați formularul de pre-consultație înainte de vizită: ${d.intakeUrl} `
    : "";
  return (
    `Programarea dumneavoastră a fost confirmată: ${d.visitTypeName} cu ${d.physicianName}, ` +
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
  if (!details?.whatsappNumber) return false;
  // Issue the pre-visit intake token now so the confirmation carries the real
  // link (null when the visit type has no published intake form).
  const intake = await createIntakeToken(input.appointmentId);
  return sendPracticeWhatsApp(
    {
      practiceId: input.practiceId,
      fromNumber: details.whatsappNumber,
      patientPhone: input.patientPhone,
      body: bookingConfirmationBody({
        ...details,
        intakeUrl: intake ? intakeUrl(intake.token) : undefined,
      }),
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
  },
): string {
  const when = formatAppTime(d.startsAt, "EEEE, d MMMM, 'ora' HH:mm");
  if (kind === "t24") {
    const nudge = d.intakeUrl
      ? ` Dacă nu ați completat formularul de pre-consultație, îl găsiți aici: ${d.intakeUrl}`
      : "";
    return (
      `Vă reamintim programarea de la ${d.practiceName}: ${d.visitTypeName} cu ${d.physicianName}, ${when}. ` +
      `Dacă nu mai puteți ajunge, răspundeți la acest mesaj și vă reprogramăm sau anulăm.` +
      nudge
    );
  }
  return `Programarea dumneavoastră la ${d.practiceName} este astăzi: ${d.visitTypeName} cu ${d.physicianName}, ${when}. Vă așteptăm!`;
}
