import "server-only";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { reminderForms } from "@/features/onboarding/server/dispatch";
import { appointmentReminderEmail, type ReminderForms } from "@/features/schedule/reminder-email";
import { appointmentPageUrl, loadAppointmentEmailContext } from "@/features/schedule/server/confirmation";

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
    const a = await loadAppointmentEmailContext(input);
    if (!a) return false;
    const [pageUrl, forms] = await Promise.all([
      appointmentPageUrl(input.practiceId, input.appointmentId),
      missingForms(input.practiceId, input.appointmentId),
    ]);
    const message = appointmentReminderEmail({
      practiceName: a.practiceName,
      patientName: a.patientName,
      forChild: a.forChild,
      startsAt: a.startsAt,
      physicianName: a.physicianName,
      visitTypeName: a.visitTypeName,
      address: a.address,
      practicePhone: a.practicePhone,
      pageUrl,
      forms,
      assetBase: process.env.APP_URL,
    });
    return await email({
      kind: "appointment_reminder",
      practiceId: input.practiceId,
      to: a.to,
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
