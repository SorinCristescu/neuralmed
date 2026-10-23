import "server-only";

import { sql } from "drizzle-orm";

import { messageSubject, type MessageSubject } from "@/features/patients/messageSubject";
import { runWithAuditedSystemContext } from "@/lib/db/session";

/**
 * Who a message about this patient speaks to (spec #1, D10): for a minor,
 * the child's first name and the Aparținător; null for an adult or an
 * unknown patient. The senders (confirmation, reminders, forms, results)
 * run outside a member's session, hence the system context.
 */
export async function readMessageSubject(practiceId: string, patientId: string): Promise<MessageSubject> {
  const [row] = (await runWithAuditedSystemContext(
    practiceId,
    { action: "patient.read", resourceTable: "tier2.patients", patientId },
    (tx) =>
      tx.execute(sql`
        select first_name, full_name, date_of_birth::text as date_of_birth, legal_guardian
        from tier2.patients where id = ${patientId}
      `),
  )) as unknown as {
    first_name: string | null;
    full_name: string;
    date_of_birth: string | null;
    legal_guardian: { name: string | null } | null;
  }[];
  if (!row) return null;
  return messageSubject({
    firstName: row.first_name,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    guardian: row.legal_guardian,
  });
}
