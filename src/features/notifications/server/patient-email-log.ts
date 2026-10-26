import "server-only";

import { and, count, desc, eq, gte, sql, type SQL } from "drizzle-orm";

import { maskEmail } from "@/features/notifications/mask-email";
import type { PatientEmailKind, PatientEmailOutcome } from "@/features/notifications/patient-email-kinds";
import { db1 } from "@/lib/db/tier1/client";
import { patientEmailLog, practices } from "@/lib/db/tier1/schema";

// Jurnalul emailurilor (0114, ticket #68). Written only by the patient sender
// (patient-email.ts), read by Platformă › Emailuri. Tier1: no message content,
// the recipient masked before it is stored.

export async function logPatientEmail(entry: {
  kind: PatientEmailKind;
  practiceId: string;
  to: string;
  outcome: PatientEmailOutcome;
  error?: string | null;
  resendId?: string | null;
}): Promise<void> {
  await db1.insert(patientEmailLog).values({
    kind: entry.kind,
    practiceId: entry.practiceId,
    recipientMasked: maskEmail(entry.to),
    outcome: entry.outcome,
    error: entry.outcome === "sent" ? null : (entry.error ?? "unknown"),
    resendId: entry.resendId ?? null,
  });
}

/**
 * How many e-mails reached Resend for this Cabinet today (Bucharest day): the
 * demo's daily limit counts these (patient-email.ts, lib/demo/mail.ts).
 */
export async function countPatientEmailsSentToday(practiceId: string): Promise<number> {
  const [row] = await db1
    .select({ n: count() })
    .from(patientEmailLog)
    .where(
      and(
        eq(patientEmailLog.practiceId, practiceId),
        eq(patientEmailLog.outcome, "sent"),
        gte(
          patientEmailLog.createdAt,
          sql`(date_trunc('day', now() at time zone 'Europe/Bucharest') at time zone 'Europe/Bucharest')`,
        ),
      ),
    );
  return row?.n ?? 0;
}

export type PatientEmailLogRow = {
  id: string;
  kind: string;
  practiceId: string;
  practiceName: string;
  recipientMasked: string;
  outcome: string;
  error: string | null;
  resendId: string | null;
  createdAt: Date;
};

/** The page shows the newest rows; older ones stay in the table. */
export const PATIENT_EMAIL_LOG_LIMIT = 200;

export async function listPatientEmailLog(
  filter: { practiceId?: string; outcome?: PatientEmailOutcome } = {},
): Promise<PatientEmailLogRow[]> {
  const where: SQL[] = [];
  if (filter.practiceId) where.push(eq(patientEmailLog.practiceId, filter.practiceId));
  if (filter.outcome) where.push(eq(patientEmailLog.outcome, filter.outcome));
  return db1
    .select({
      id: patientEmailLog.id,
      kind: patientEmailLog.kind,
      practiceId: patientEmailLog.practiceId,
      practiceName: practices.name,
      recipientMasked: patientEmailLog.recipientMasked,
      outcome: patientEmailLog.outcome,
      error: patientEmailLog.error,
      resendId: patientEmailLog.resendId,
      createdAt: patientEmailLog.createdAt,
    })
    .from(patientEmailLog)
    .innerJoin(practices, eq(practices.id, patientEmailLog.practiceId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(patientEmailLog.createdAt))
    .limit(PATIENT_EMAIL_LOG_LIMIT);
}

/** The Cabinet filter's choices: every cabinet that has e-mailed a patient. */
export async function listPatientEmailPractices(): Promise<{ id: string; name: string }[]> {
  return db1
    .selectDistinct({ id: practices.id, name: practices.name })
    .from(patientEmailLog)
    .innerJoin(practices, eq(practices.id, patientEmailLog.practiceId))
    .orderBy(practices.name);
}
