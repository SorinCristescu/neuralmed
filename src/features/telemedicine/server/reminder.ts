import "server-only";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { loadAppointmentEmailContext } from "@/features/schedule/server/confirmation";
import { teleconsultReminderEmail } from "@/features/telemedicine/emails";

// The memento of one Teleconsultație, 10 minutes before (#252, Q-B4). The
// cron (inngest/send-teleconsult-reminders.ts) decides which are due; this
// sends one: to the address on the Fișa, with the way into the call. Through
// the one patient sender, so every attempt is in the jurnalul emailurilor.
// Never throws. Returns true only when Resend accepted it.

export async function sendTeleconsultReminder(
  input: { practiceId: string; appointmentId: string },
  email: PatientEmailSender = sendPatientEmail,
): Promise<boolean> {
  try {
    const a = await loadAppointmentEmailContext(input);
    if (!a) return false;
    const base = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");
    const message = teleconsultReminderEmail({
      practiceName: a.practiceName,
      patientName: a.patientName,
      forChild: a.forChild,
      startsAt: a.startsAt,
      physicianName: a.physicianName,
      // The call page arrives with 5.4 (#253); until then the Programare in the portal.
      joinUrl: `${base}/portal/programari/${input.appointmentId}`,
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
      `[telemedicine] memento failed for appointment ${input.appointmentId}:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
