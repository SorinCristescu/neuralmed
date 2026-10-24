import { whose } from "@/features/patients/messageSubject";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import {
  appointmentDetails,
  reminderBody,
} from "@/features/reception/server/messages";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { sendPatientEmail } from "@/features/notifications/server/patient-email";
import {
  validateTwilioSignature,
  webhookUrlFromRequest,
} from "@/lib/messaging/twilio";
import { and, eq, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";

// Twilio delivery-status callback (spec §15.1). The send stamps this URL
// with IDs-only query params. Only WhatsApp reminders sent before ticket #73
// (the memento is an e-mail now) can still call back here;
// Twilio signs the FULL URL including the query, so the params are
// tamper-evident. On a terminal WhatsApp failure the reminder falls back to
// email — the one channel cascade the platform supports today.
//
// Always 200 on handled requests: a 5xx makes Twilio retry, and a retried
// "undelivered" would double-send the fallback email.

const querySchema = z.object({
  kind: z.enum(["reminder_t24", "reminder_t2"]),
  practiceId: z.uuid(),
  appointmentId: z.uuid(),
});

// Terminal non-delivery states — "sent"/"delivered"/"read" need nothing.
const FAILED = new Set(["undelivered", "failed"]);

async function patientEmail(
  practiceId: string,
  appointmentId: string,
): Promise<string | null> {
  // Two hops on purpose: the tier2 worker role has no grant on tier1 tables,
  // so the appointment→patient ref resolves on tier1 first.
  const [appt] = await db1
    .select({ patientRef: appointments.patientRef })
    .from(appointments)
    .where(
      and(
        eq(appointments.id, appointmentId),
        eq(appointments.practiceId, practiceId),
      ),
    )
    .limit(1);
  if (!appt?.patientRef) return null;
  const rows = await runWithAuditedSystemContext(
    practiceId,
    {
      action: "patient.read",
      resourceTable: "tier2.patients",
      patientId: appt.patientRef,
    },
    async (tx) =>
      (await tx.execute(sql`
        select email from tier2.patients where id = ${appt.patientRef}
      `)) as unknown as { email: string | null }[],
  );
  return rows[0]?.email ?? null;
}

export async function POST(request: NextRequest) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) {
    console.error("[twilio] TWILIO_AUTH_TOKEN unset — rejecting status webhook");
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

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

  const status = params.MessageStatus ?? "";
  if (!FAILED.has(status)) return NextResponse.json({ ok: true });

  const query = querySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!query.success) return NextResponse.json({ ok: true });
  const { kind, practiceId, appointmentId } = query.data;

  try {
    // WhatsApp could not deliver this reminder — try email. Same content
    // rules as WhatsApp: appointment logistics only, no clinical detail.
    const details = await appointmentDetails(practiceId, appointmentId);
    const email = details ? await patientEmail(practiceId, appointmentId) : null;
    if (details && email) {
      const delivered = await sendPatientEmail({
        kind: "appointment_reminder",
        practiceId,
        to: email,
        subject: `Programarea ${whose(details.forChild)} — ${details.practiceName}`,
        text: reminderBody(kind === "reminder_t24" ? "t24" : "t2", details),
      });
      console.log(
        `[status] reminder ${kind} for appointment ${appointmentId}: WhatsApp ${status}, email fallback ${delivered ? "sent" : "not sent"}`,
      );
    } else {
      console.warn(
        `[status] reminder ${kind} for appointment ${appointmentId}: WhatsApp ${status}, no email on file — reminder lost`,
      );
    }
  } catch (err) {
    // Never 5xx: a Twilio retry would double-send the fallback.
    console.error(
      "[status] fallback failed:",
      err instanceof Error ? err.message : err,
    );
  }
  return NextResponse.json({ ok: true });
}
