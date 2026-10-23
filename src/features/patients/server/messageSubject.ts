import "server-only";

import { sql } from "drizzle-orm";

import { consentSignerFor, type ConsentSigner } from "@/features/patients/consentSigner";
import { messageSubject, type MessageSubject } from "@/features/patients/messageSubject";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, runWithAuditedSystemContext } from "@/lib/db/session";

/**
 * Who a message about this patient speaks to (spec #1, D10): for a minor,
 * the child's first name and the Aparținător; null for an adult or an
 * unknown patient. The senders (confirmation, reminders, forms, results)
 * run outside a member's session, hence the system context.
 */
export async function readMessageSubject(
  practiceId: string,
  patientId: string,
  /** A member sending (a physician confirming results): audited as them. */
  member?: PracticeContext,
): Promise<MessageSubject> {
  const audit = { action: "patient.read" as const, resourceTable: "tier2.patients", patientId };
  const read = (tx: Parameters<Parameters<typeof runWithAuditedSystemContext>[2]>[0]) =>
    tx.execute(sql`
      select first_name, full_name, date_of_birth::text as date_of_birth, legal_guardian
      from tier2.patients where id = ${patientId}
    `);
  const [row] = (await (member
    ? runWithAuditedPracticeContext(member, audit, read)
    : runWithAuditedSystemContext(practiceId, audit, read))) as unknown as {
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

/**
 * Who signs this patient's consents (#46): the patient, or the Aparținător in
 * their name. Read on the server, never claimed by a browser or a tablet.
 */
export async function readConsentSigner(
  practiceId: string,
  patientId: string,
  member?: PracticeContext,
): Promise<ConsentSigner> {
  const audit = { action: "patient.read" as const, resourceTable: "tier2.patients", patientId };
  const read = (tx: Parameters<Parameters<typeof runWithAuditedSystemContext>[2]>[0]) =>
    tx.execute(sql`
      select first_name, full_name, date_of_birth::text as date_of_birth, legal_guardian
      from tier2.patients where id = ${patientId}
    `);
  const [row] = (await (member
    ? runWithAuditedPracticeContext(member, audit, read)
    : runWithAuditedSystemContext(practiceId, audit, read))) as unknown as {
    first_name: string | null;
    full_name: string;
    date_of_birth: string | null;
    legal_guardian: { name: string | null; relation: string | null } | null;
  }[];
  if (!row) return { signedBy: "patient" };
  return consentSignerFor({
    firstName: row.first_name,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    guardian: row.legal_guardian,
  });
}

/**
 * The child a message names, or null — best effort: a failed read sends the
 * message as it always was, and is logged.
 */
export async function childToName(practiceId: string, patientId: string, member?: PracticeContext): Promise<string | null> {
  try {
    return (await readMessageSubject(practiceId, patientId, member))?.child ?? null;
  } catch (err) {
    console.error("[messages] reading the patient for the greeting failed:", err instanceof Error ? err.message : err);
    return null;
  }
}
