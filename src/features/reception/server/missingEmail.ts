import "server-only";

import { sql } from "drizzle-orm";

import { formatWhen } from "@/features/reception/server/staging";
import { createSystemTask } from "@/features/tasks/server/tasks";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";

// «Lipsește emailul» (ticket #76, spec #65): the Recepția AI asks for the
// email at a phone booking. When the Fișă still has none once the call can no
// longer collect it (the caller has no email, it could not be dictated, or the
// Fișă already existed and the AI writes nothing on it), the Programare stands
// and Recepția gets a task to call and record it (with any address dictated,
// to confirm). Filed after the form step of a Fișă this booking created, which
// can still take the address (server/formStep.ts). Recepția sees and resolves
// these tasks (0118); one stays open per Pacient.

export const MISSING_EMAIL_REASON = "Recepția AI nu a putut lua adresa de email la telefon";
export const DICTATED_EMAIL_REASON = "Adresa dictată la telefon nu e confirmată: confirmați-o cu pacientul";

/** What the call knows for the task: who to call back, and any address dictated. */
export type MissingEmailCall = {
  /** The number the booking came from. */
  callerPhone: string;
  /** Read back and confirmed on the phone, but never written on an existing Fișă. */
  dictatedEmail?: string;
};

/**
 * After a phone booking: files the task when the Pacient of the appointment
 * has neither an email nor «Fără email» on the Fișă, or has no email and
 * dictated one (it goes to Recepția even past «Fără email»). Returns whether
 * a task was opened.
 */
export async function askReceptionForMissingEmail(
  input: { practiceId: string; appointmentId: string } & MissingEmailCall,
): Promise<boolean> {
  const [appointment] = (await db1.execute(sql`
    select patient_ref, starts_at from tier1.appointments
    where id = ${input.appointmentId} and practice_id = ${input.practiceId}
  `)) as unknown as { patient_ref: string; starts_at: Date | string }[];
  if (!appointment) return false;
  const patientId = appointment.patient_ref;

  const [patient] = (await runWithAuditedSystemContext(
    input.practiceId,
    { action: "patient.read", resourceTable: "tier2.patients", patientId },
    (tx) =>
      tx.execute(sql`
        select full_name,
               nullif(btrim(email), '') is not null as has_email,
               no_email_reason is not null as marked_no_email
        from tier2.patients where id = ${patientId}
      `),
  )) as unknown as { full_name: string; has_email: boolean; marked_no_email: boolean }[];
  if (!patient || patient.has_email || (patient.marked_no_email && !input.dictatedEmail)) return false;

  const { created } = await createSystemTask({
    practiceId: input.practiceId,
    assigneeRole: "assistant",
    source: "missing_email",
    patientId,
    detail: {
      patientId,
      patientName: patient.full_name,
      patientPhone: input.callerPhone,
      appointmentId: input.appointmentId,
      startsAtLocal: formatWhen(new Date(appointment.starts_at).toISOString()),
      channel: "voice",
      reason: input.dictatedEmail ? DICTATED_EMAIL_REASON : MISSING_EMAIL_REASON,
      ...(input.dictatedEmail ? { dictatedEmail: input.dictatedEmail } : {}),
    },
  });
  return created;
}
