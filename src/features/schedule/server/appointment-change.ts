import "server-only";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { appointmentCancelledEmail, appointmentMovedEmail } from "@/features/schedule/change-email";
import type { AppointmentChannel } from "@/features/schedule/server/appointments";
import { loadAppointmentEmailContext } from "@/features/schedule/server/confirmation";
import { isDemo } from "@/lib/demo/mode";

// The move and cancellation e-mails of a Programare (ticket #70, spec #65).
// The funnel's two writers (rescheduleAppointmentForContext,
// cancelAppointmentForContext) call these once, after the write succeeded, so
// every author — the Recepție, the Recepția AI, the Medic — sends them by
// construction.
//
// The same exceptions as the confirmation: nothing for a Programare made as
// Venit direct (Canal «direct»), on the demo, in the reception test cabinet,
// or for a Pacient with no e-mail on the Fișa (loadAppointmentEmailContext).
// Never throws: a failed e-mail must not undo a move or a cancellation; the
// one patient sender logs every attempt in the jurnalul emailurilor.

type ChangeInput = { practiceId: string; appointmentId: string; channel: AppointmentChannel };

/** After a move: the new time (read back from the row) and the old one. */
export async function sendAppointmentMoved(
  input: ChangeInput & { previousStartsAt: Date },
  email: PatientEmailSender = sendPatientEmail,
): Promise<boolean> {
  if (input.channel === "direct" || isDemo()) return false;
  try {
    const a = await loadAppointmentEmailContext(input);
    if (!a) return false;
    const message = appointmentMovedEmail({
      ...a,
      previousStartsAt: input.previousStartsAt,
      assetBase: process.env.APP_URL,
    });
    return await email({
      kind: "appointment_moved",
      practiceId: input.practiceId,
      to: a.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  } catch (err) {
    console.error(
      `[schedule] move e-mail failed for appointment ${input.appointmentId}:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}

/** After a cancellation: which Programare no longer takes place. */
export async function sendAppointmentCancelled(
  input: ChangeInput,
  email: PatientEmailSender = sendPatientEmail,
): Promise<boolean> {
  if (input.channel === "direct" || isDemo()) return false;
  try {
    const a = await loadAppointmentEmailContext(input);
    if (!a) return false;
    const message = appointmentCancelledEmail({ ...a, assetBase: process.env.APP_URL });
    return await email({
      kind: "appointment_cancelled",
      practiceId: input.practiceId,
      to: a.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  } catch (err) {
    console.error(
      `[schedule] cancellation e-mail failed for appointment ${input.appointmentId}:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
