import "server-only";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { loadAppointmentEmailContext } from "@/features/schedule/server/confirmation";
import { teleconsultNotHeldEmail } from "@/features/telemedicine/emails";

// The e-mail of a Teleconsultație that did not happen (#256): not held for
// technical reasons, the doctor never came in, the patient did not come. To
// the address on the Fișa, through the one patient sender (jurnalul
// emailurilor; the demo's own rules). Never throws; true only when sent.

export async function sendTeleconsultNotHeld(
  input: { practiceId: string; appointmentId: string; outcome: "technical" | "doctor_absent" | "patient_absent" },
  email: PatientEmailSender = sendPatientEmail,
): Promise<boolean> {
  try {
    const a = await loadAppointmentEmailContext(input);
    if (!a) return false;
    const base = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");
    const message = teleconsultNotHeldEmail({
      outcome: input.outcome,
      practiceName: a.practiceName,
      patientName: a.patientName,
      forChild: a.forChild,
      startsAt: a.startsAt,
      physicianName: a.physicianName,
      contact: a.teleconsult?.contact || a.practicePhone || a.practiceName,
      bookUrl: `${base}/portal/programari/noua`,
      assetBase: process.env.APP_URL,
    });
    return await email({
      kind: "teleconsult_not_held",
      practiceId: input.practiceId,
      to: a.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  } catch (err) {
    console.error(
      `[telemedicine] not-held e-mail failed for appointment ${input.appointmentId}:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
