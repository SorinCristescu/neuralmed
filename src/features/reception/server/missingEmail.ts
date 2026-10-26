import "server-only";

import { sql } from "drizzle-orm";

import { createSystemTask } from "@/features/tasks/server/tasks";
import { runWithAuditedSystemContext } from "@/lib/db/session";

// «Lipsește emailul» (ticket #76, spec #65): the Recepția AI asks for the
// email at a phone booking. When the Fișă still has none afterwards (the
// caller has no email, it could not be dictated, or the Fișă already existed
// and the AI writes nothing on it), the Programare stands and Recepția gets
// a task to call and record it. Recepția sees and resolves these tasks
// (0118); one stays open per Pacient.

export const MISSING_EMAIL_REASON = "Recepția AI nu a putut lua adresa de email la telefon";

/**
 * After a phone booking: files the task when the Pacient has neither an
 * email nor «Fără email» on the Fișă. Returns whether a task was opened.
 */
export async function askReceptionForMissingEmail(input: {
  practiceId: string;
  patientId: string;
  appointmentId: string;
  /** Who to call back: the number the booking came from. */
  callerPhone: string;
  /** The appointment as the caller heard it. */
  startsAtLocal: string;
}): Promise<boolean> {
  const [patient] = (await runWithAuditedSystemContext(
    input.practiceId,
    { action: "patient.read", resourceTable: "tier2.patients", patientId: input.patientId },
    (tx) =>
      tx.execute(sql`
        select full_name,
               nullif(btrim(email), '') is not null or no_email_reason is not null as settled
        from tier2.patients where id = ${input.patientId}
      `),
  )) as unknown as { full_name: string; settled: boolean }[];
  if (!patient || patient.settled) return false;

  const { created } = await createSystemTask({
    practiceId: input.practiceId,
    assigneeRole: "assistant",
    source: "missing_email",
    patientId: input.patientId,
    detail: {
      patientId: input.patientId,
      patientName: patient.full_name,
      patientPhone: input.callerPhone,
      appointmentId: input.appointmentId,
      startsAtLocal: input.startsAtLocal,
      channel: "voice",
      reason: MISSING_EMAIL_REASON,
    },
  });
  return created;
}
