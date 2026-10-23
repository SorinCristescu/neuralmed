import "server-only";

import { sql } from "drizzle-orm";

import { duplicateReason, type DuplicateReason } from "@/features/patients/match";
import type { PatientCandidate } from "@/features/patients/server/identity";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, type Tier2Tx } from "@/lib/db/session";
import { phoneVariants } from "@/lib/phone";

// Posibil duplicat (spec #1, D14–D15): pairs of a cabinet's patients that
// may be one person. The system flags a pair when a patient is created (or
// when detection runs again, D17); a member flags one by hand or rejects it.
// A pair is one row whatever its order, so a rejected pair is never proposed
// again (D15): flagging only ever inserts, and skips a pair that exists.

/** Why the system flagged a pair; null when a member did. */
export type FlagReason = "unsure-match" | DuplicateReason;

/** Who flagged a pair: detection, or a member by hand. */
export type PairSource = "system" | "member";

export type DuplicatePair = {
  id: string;
  source: PairSource;
  reason: FlagReason | null;
  /** The member who flagged it by hand. */
  flaggedBy: string | null;
  createdAt: string;
  /** The patient this one may be. */
  other: PatientCandidate;
};

/** A patient as detection compares it. */
export type DetectionSubject = {
  id: string;
  fullName: string;
  phone: string | null;
  dateOfBirth: string | null;
};

/**
 * Flag the pairs of this patient with every other patient of the cabinet
 * who may be the same person (D14). unsureIds: the candidates the reception
 * AI could not choose among before it created this patient («creează și
 * semnalează»). Runs inside the caller's transaction.
 */
export async function flagDuplicates(
  tx: Tier2Tx,
  practiceId: string,
  patient: DetectionSubject,
  unsureIds: string[] = [],
): Promise<void> {
  const variants = patient.phone ? phoneVariants(patient.phone) : [];
  const onPhone = variants.length
    ? sql`phone in (${sql.join(variants.map((v) => sql`${v}`), sql`, `)})`
    : sql`false`;
  const bornSameDay = patient.dateOfBirth ? sql`date_of_birth = ${patient.dateOfBirth}::date` : sql`false`;
  const others = (await tx.execute(sql`
    select id, full_name, phone, date_of_birth::text as date_of_birth
    from tier2.patients
    where id <> ${patient.id} and (${onPhone} or ${bornSameDay})
  `)) as unknown as { id: string; full_name: string; phone: string | null; date_of_birth: string | null }[];

  const flags = new Map<string, FlagReason>(unsureIds.filter((i) => i !== patient.id).map((i) => [i, "unsure-match"]));
  for (const o of others) {
    if (flags.has(o.id)) continue;
    const reason = duplicateReason(patient, { fullName: o.full_name, phone: o.phone, dateOfBirth: o.date_of_birth });
    if (reason) flags.set(o.id, reason);
  }
  for (const [otherId, reason] of flags) {
    await insertPair(tx, practiceId, patient.id, otherId, { source: "system", reason, flaggedBy: null });
  }
}

/** One row per pair, in either order; a pair that exists is left as it is. */
async function insertPair(
  tx: Tier2Tx,
  practiceId: string,
  a: string,
  b: string,
  flag: { source: PairSource; reason: FlagReason | null; flaggedBy: string | null },
): Promise<boolean> {
  const added = (await tx.execute(sql`
    insert into tier2.patient_duplicates (practice_id, patient_a, patient_b, source, reason, flagged_by)
    values (${practiceId}, least(${a}::uuid, ${b}::uuid), greatest(${a}::uuid, ${b}::uuid),
            ${flag.source}, ${flag.reason}, ${flag.flaggedBy})
    on conflict (practice_id, patient_a, patient_b) do nothing
    returning id
  `)) as unknown as { id: string }[];
  return added.length > 0;
}

/** Detection again for a patient the cabinet already has (the launch scan, D17). */
export async function detectDuplicatesFor(ctx: PracticeContext, patientId: string): Promise<void> {
  await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patient_duplicates", patientId },
    async (tx) => {
      const [p] = (await tx.execute(sql`
        select id, full_name, phone, date_of_birth::text as date_of_birth
        from tier2.patients where id = ${patientId}
      `)) as unknown as { id: string; full_name: string; phone: string | null; date_of_birth: string | null }[];
      if (!p) return;
      await flagDuplicates(tx, ctx.practiceId, {
        id: p.id,
        fullName: p.full_name,
        phone: p.phone,
        dateOfBirth: p.date_of_birth,
      });
    },
  );
}

/** The open Posibil duplicat pairs of a patient, oldest first. */
export async function listDuplicatesOf(ctx: PracticeContext, patientId: string): Promise<DuplicatePair[]> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patient_duplicates", patientId },
    async (tx) =>
      (await tx.execute(sql`
        select d.id, d.source, d.reason, d.flagged_by, d.created_at,
               p.id as other_id, p.full_name, p.phone, p.date_of_birth::text as date_of_birth
        from tier2.patient_duplicates d
        join tier2.patients p
          on p.id = case when d.patient_a = ${patientId}::uuid then d.patient_b else d.patient_a end
        where d.status = 'open' and (d.patient_a = ${patientId}::uuid or d.patient_b = ${patientId}::uuid)
        order by d.created_at, d.id
      `)) as unknown as {
        id: string;
        source: PairSource;
        reason: FlagReason | null;
        flagged_by: string | null;
        created_at: string | Date;
        other_id: string;
        full_name: string;
        phone: string | null;
        date_of_birth: string | null;
      }[],
  );
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    reason: r.reason,
    flaggedBy: r.flagged_by,
    createdAt: new Date(r.created_at).toISOString(),
    other: {
      id: r.other_id,
      fullName: r.full_name,
      phone: r.phone,
      dateOfBirth: r.date_of_birth ? r.date_of_birth.slice(0, 10) : null,
    },
  }));
}

/**
 * A member flags two patients by hand. "already": the pair exists — still
 * open, or rejected («Nu sunt aceeași persoană» holds for good, D15).
 * "gone": one of them is not a patient of this cabinet.
 */
export async function flagPair(
  ctx: PracticeContext,
  patientId: string,
  otherId: string,
): Promise<"flagged" | "already" | "gone"> {
  return runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patient_duplicates", patientId },
    async (tx) => {
      const visible = (await tx.execute(sql`
        select id from tier2.patients where id in (${patientId}, ${otherId})
      `)) as unknown as { id: string }[];
      if (visible.length < 2) return "gone";
      const added = await insertPair(tx, ctx.practiceId, patientId, otherId, {
        source: "member",
        reason: null,
        flaggedBy: ctx.memberId || null,
      });
      return added ? "flagged" : "already";
    },
  );
}

/** «Nu sunt aceeași persoană» (D15). "gone": no open pair of this cabinet. */
export async function rejectPair(ctx: PracticeContext, pairId: string): Promise<"rejected" | "gone"> {
  return runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patient_duplicates", resourceId: pairId },
    async (tx) => {
      const closed = (await tx.execute(sql`
        update tier2.patient_duplicates
        set status = 'rejected', resolved_by = ${ctx.memberId || null}, resolved_at = now()
        where id = ${pairId} and status = 'open'
        returning id
      `)) as unknown as { id: string }[];
      return closed.length ? "rejected" : "gone";
    },
  );
}
