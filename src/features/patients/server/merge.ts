import "server-only";

import { sql } from "drizzle-orm";

import { refreshUserAccountForPatient } from "@/features/accounts/server/user-accounts";
import {
  DIFFERENT_CNPS,
  mergeIdentity,
  typedNameMatches,
  type MergeChoices,
  type MergeOutcome,
  type MergeRecord,
} from "@/features/patients/merge";
import { canClinical, canManage } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, type Tier2Tx } from "@/lib/db/session";

// Unirea fișelor (spec #1, D16): Personalul clinic joins two records of one
// person. The rows move in the database (tier2.merge_patients, 0109), in one
// transaction with the merge log; this module reads the two records, applies
// the identity rule (features/patients/merge.ts) and checks the typed name.

export type MergePair = { keep: MergeRecord & { id: string }; absorb: MergeRecord & { id: string } };

export type MergeResult =
  | { ok: true; keptId: string; moved: Record<string, number> }
  | { ok: false; code: "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "GONE"; error: string };

const REFUSAL: Record<string, { code: "FORBIDDEN" | "CONFLICT" | "GONE"; error: string }> = {
  "merge:role": { code: "FORBIDDEN", error: "Doar Personalul clinic unește fișe." },
  "merge:same": { code: "CONFLICT", error: "Alegeți două fișe diferite." },
  "merge:gone": { code: "GONE", error: "Una dintre fișe nu mai există." },
  "merge:cabinet": { code: "GONE", error: "Se pot uni doar fișe create în acest cabinet." },
  "merge:cnp": { code: "CONFLICT", error: DIFFERENT_CNPS },
  "merge:portal": { code: "CONFLICT", error: "Fiecare fișă e legată de alt cont din portal: sunt două persoane." },
};

async function readRecord(tx: Tier2Tx, practiceId: string, id: string): Promise<(MergeRecord & { id: string }) | null> {
  const [r] = (await tx.execute(sql`
    select p.id, p.full_name, coalesce(p.cnp_valid, false) as cnp_valid, p.created_by_practice_id,
           p.first_name, p.family_name, p.cnp, p.date_of_birth::text as date_of_birth, p.sex, p.phone, p.email,
           p.citizenship, p.id_doc_type, p.id_doc_number, p.address_line, p.address_city, p.address_county,
           pp.family_doctor
    from tier2.patients p
    left join tier2.practice_patient pp on pp.patient_id = p.id and pp.practice_id = ${practiceId}
    where p.id = ${id}
  `)) as unknown as (Record<string, string | null> & { cnp_valid: boolean; created_by_practice_id: string })[];
  // Only the cabinet's own patients are merged (ADR 0001).
  if (!r || r.created_by_practice_id !== practiceId) return null;
  return {
    id: r.id!,
    fullName: r.full_name ?? "",
    cnpValid: r.cnp_valid,
    first_name: r.first_name,
    family_name: r.family_name,
    cnp: r.cnp,
    date_of_birth: r.date_of_birth,
    sex: r.sex,
    phone: r.phone,
    email: r.email,
    citizenship: r.citizenship,
    id_doc_type: r.id_doc_type,
    id_doc_number: r.id_doc_number,
    address_line: r.address_line,
    address_city: r.address_city,
    address_county: r.address_county,
    family_doctor: r.family_doctor,
  };
}

/** The two records, as the merge screen shows them; null when either is not the cabinet's. */
export async function loadMergePair(ctx: PracticeContext, keepId: string, absorbId: string): Promise<MergePair | null> {
  if (!canClinical(ctx) || keepId === absorbId) return null;
  // One audit row per record read: the log says whose data was seen.
  const read = (id: string) =>
    runWithAuditedPracticeContext(ctx, { action: "patient.read", resourceTable: "tier2.patients", patientId: id }, (tx) =>
      readRecord(tx, ctx.practiceId, id),
    );
  const [keep, absorb] = await Promise.all([read(keepId), read(absorbId)]);
  return keep && absorb ? { keep, absorb } : null;
}

/**
 * Join absorbId into keepId. Irreversible: the person must type the whole
 * name the Fișa principală will carry.
 */
export async function mergePatientsForContext(
  ctx: PracticeContext,
  input: { keepId: string; absorbId: string; choices: MergeChoices; typedName: string },
): Promise<MergeResult> {
  if (!canClinical(ctx)) return { ok: false, ...REFUSAL["merge:role"] };
  const pair = await loadMergePair(ctx, input.keepId, input.absorbId);
  if (!pair) return { ok: false, ...REFUSAL["merge:cabinet"] };
  const outcome: MergeOutcome = mergeIdentity(pair.keep, pair.absorb, input.choices);
  if (outcome.blocked) return { ok: false, code: "CONFLICT", error: outcome.blocked };
  if (!typedNameMatches(input.typedName, outcome.fullName)) {
    return { ok: false, code: "VALIDATION", error: `Pentru confirmare, tastați numele complet: ${outcome.fullName}.` };
  }

  let moved: Record<string, number>;
  try {
    moved = await runWithAuditedPracticeContext(
      ctx,
      { action: "patient.write", resourceTable: "tier2.patients", patientId: input.keepId, resourceId: input.absorbId },
      async (tx) => {
        const [row] = (await tx.execute(sql`
          select tier2.merge_patients(${input.keepId}::uuid, ${input.absorbId}::uuid,
                                      ${JSON.stringify(outcome.identity)}::jsonb) as result
        `)) as unknown as { result: { moved: Record<string, number> } }[];
        return row.result.moved;
      },
    );
  } catch (err) {
    const refusal = Object.entries(REFUSAL).find(([key]) => errorText(err).includes(key));
    if (refusal) return { ok: false, ...refusal[1] };
    throw err;
  }

  // The tier1 directory the automations read follows the kept identity.
  await refreshUserAccountForPatient({
    patientRef: input.keepId,
    fullName: outcome.fullName,
    phone: outcome.identity.phone,
    email: outcome.identity.email,
  }).catch((err: unknown) =>
    console.error("[merge] user_accounts refresh failed:", err instanceof Error ? err.message : err),
  );
  return { ok: true, keptId: input.keepId, moved };
}

function errorText(err: unknown): string {
  const parts: string[] = [];
  for (let e = err as { message?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.message) parts.push(e.message);
  }
  return parts.join(" ");
}

export type MergeLogEntry = {
  id: string;
  mergedAt: string;
  mergedBy: string | null;
  keptId: string;
  /** The Fișa principală's name now; null if it was merged away since. */
  keptName: string | null;
  absorbedName: string;
  movedRows: number;
};

/**
 * Jurnalul unirilor (spec #1, user story 55): who joined which records, when.
 * The admin and Personalul clinic read it.
 */
export async function listMergesForContext(ctx: PracticeContext): Promise<MergeLogEntry[] | null> {
  if (!canClinical(ctx) && !canManage(ctx)) return null;
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patient_merges" },
    async (tx) =>
      (await tx.execute(sql`
        select m.id, m.merged_at, m.merged_by, m.kept_patient_id, p.full_name as kept_name,
               m.absorbed ->> 'full_name' as absorbed_name,
               coalesce((select sum(value::int) from jsonb_each_text(m.moved)), 0)::int as moved_rows
        from tier2.patient_merges m
        left join tier2.patients p on p.id = m.kept_patient_id
        order by m.merged_at desc
        limit 200
      `)) as unknown as {
        id: string;
        merged_at: string | Date;
        merged_by: string | null;
        kept_patient_id: string;
        kept_name: string | null;
        absorbed_name: string | null;
        moved_rows: number;
      }[],
  );
  return rows.map((r) => ({
    id: r.id,
    mergedAt: new Date(r.merged_at).toISOString(),
    mergedBy: r.merged_by,
    keptId: r.kept_patient_id,
    keptName: r.kept_name,
    absorbedName: r.absorbed_name ?? "—",
    movedRows: r.moved_rows,
  }));
}
