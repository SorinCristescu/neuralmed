import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { reminderForms } from "@/features/onboarding/server/dispatch";
import { messageSubject } from "@/features/patients/messageSubject";
import { appointmentReminderEmail, type ReminderForms } from "@/features/schedule/reminder-email";
import { appointmentPageUrl } from "@/features/schedule/server/confirmation";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// The memento of one Programare (ticket #73, spec #65), 24 h before. The cron
// (inngest/send-reminders.ts) decides WHICH Programări are due; this sends
// one of them: ONE e-mail, to the address on the Fișa (for a minor, the one
// the Aparținător gave), with the Programare's page (confirm, cancel) and the
// forms only while some are missing.
//
// Through the one patient sender, so every attempt is a row in the jurnalul
// emailurilor. Never throws. Returns true only when Resend accepted it.

export async function sendAppointmentReminder(
  input: { practiceId: string; appointmentId: string },
  email: PatientEmailSender = sendPatientEmail,
): Promise<boolean> {
  try {
    const [row] = await db1
      .select({
        startsAt: appointments.startsAt,
        patientRef: appointments.patientRef,
        physicianName: members.displayName,
        visitTypeName: visitTypes.name,
        practiceName: practices.name,
        addressLine: practices.addressLine,
        city: practices.city,
        county: practices.county,
        contactPhone: practices.contactPhone,
      })
      .from(appointments)
      .innerJoin(practices, eq(practices.id, appointments.practiceId))
      .innerJoin(members, eq(members.id, appointments.physicianId))
      .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
      .where(and(eq(appointments.id, input.appointmentId), eq(appointments.practiceId, input.practiceId)))
      .limit(1);
    if (!row) return false;

    const [patient] = (await runWithAuditedSystemContext(
      input.practiceId,
      { action: "patient.read", resourceTable: "tier2.patients", patientId: row.patientRef },
      (tx) =>
        tx.execute(sql`
          select email, first_name, full_name, date_of_birth::text as date_of_birth, legal_guardian
          from tier2.patients where id = ${row.patientRef}
        `),
    )) as unknown as {
      email: string | null;
      first_name: string | null;
      full_name: string;
      date_of_birth: string | null;
      legal_guardian: { name: string | null } | null;
    }[];
    const to = patient?.email?.trim();
    if (!to) return false;

    const subject = messageSubject({
      firstName: patient.first_name,
      fullName: patient.full_name,
      dateOfBirth: patient.date_of_birth,
      guardian: patient.legal_guardian,
    });
    const [pageUrl, forms] = await Promise.all([
      appointmentPageUrl(input.practiceId, input.appointmentId),
      missingForms(input.practiceId, input.appointmentId),
    ]);
    const message = appointmentReminderEmail({
      practiceName: row.practiceName,
      patientName: subject ? subject.guardianName : patient.full_name,
      forChild: subject?.child ?? null,
      startsAt: row.startsAt,
      physicianName: row.physicianName,
      visitTypeName: row.visitTypeName,
      address: [row.addressLine, row.city, row.county].filter(Boolean).join(", ") || null,
      practicePhone: row.contactPhone,
      pageUrl,
      forms,
      assetBase: process.env.APP_URL,
    });
    return await email({
      kind: "appointment_reminder",
      practiceId: input.practiceId,
      to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  } catch (err) {
    console.error(
      `[reminders] memento failed for appointment ${input.appointmentId}:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}

/** The forms still missing, or null: the memento never waits on them. */
async function missingForms(practiceId: string, appointmentId: string): Promise<ReminderForms | null> {
  try {
    return await reminderForms(practiceId, appointmentId);
  } catch (err) {
    console.error(
      `[reminders] no forms for appointment ${appointmentId}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
