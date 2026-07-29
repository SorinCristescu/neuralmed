import "server-only";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";

// Lab results core (W2, per docs/brief-lab-catalogue.md; feeds TASK-094).
// Non-negotiables carried from the brief:
//   · reference ranges are stored AS ISSUED on each result — this module
//     never reads ranges from the catalogue and never computes an
//     abnormal/normal judgment (no comparison of value vs range, anywhere);
//   · every value is physician-confirmed (draft → confirmed) before it
//     counts as part of the record or triggers any notification.

export type LabResultFailure = { code: "GONE" | "VALIDATION"; message: string };
const failure = (code: LabResultFailure["code"], message: string) =>
  ({ ok: false as const, error: { code, message } });

export type LabResultInput = {
  patientId: string;
  labTestRef: string | null; // tier1.lab_tests.id, or null for off-catalogue
  testName: string;
  performedByLab: string;
  collectedAt: string; // ISO date
  valueText: string;
  unit: string | null;
  referenceRange: string | null; // exactly as printed by the issuing lab
  note: string | null;
  // Set by the extraction job (0057): the uploaded document this value was
  // read from. Absent for manual entry.
  sourceDocumentId?: string;
  // Extraction keeps the bulletin's printed name as test_name even when a
  // catalogue ref is linked: the fuzzy link is a SUGGESTION, and the doctor
  // confirming a value must read what the lab printed, not what the matcher
  // guessed. Manual entry (catalogue picked by a human) still denormalizes.
  preservePrintedName?: boolean;
};

export async function addLabResultForContext(
  ctx: PracticeContext,
  input: LabResultInput,
): Promise<{ ok: true; resultId: string } | { ok: false; error: LabResultFailure }> {
  let testName = input.testName.trim();
  if (input.labTestRef) {
    // Catalogue linkage: denormalize the canonical name at write time.
    // (lab_tests has no drizzle mirror — raw SQL, the databases.ts pattern.)
    const rows = (await db1.execute(sql`
      select name from tier1.lab_tests where id = ${input.labTestRef}
    `)) as unknown as { name: string }[];
    if (rows.length === 0) {
      return failure("VALIDATION", "Analiza aleasă nu există în catalog.");
    }
    if (!input.preservePrintedName) testName = rows[0].name;
  }
  if (!testName) return failure("VALIDATION", "Numele analizei este obligatoriu.");
  if (!input.valueText.trim()) {
    return failure("VALIDATION", "Valoarea rezultatului este obligatorie.");
  }

  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_result.write",
      resourceTable: "tier2.lab_results",
      patientId: input.patientId,
    },
    async (tx) =>
      (await tx.execute(sql`
        insert into tier2.lab_results
          (practice_id, patient_id, physician_id, lab_test_ref, test_name,
           performed_by_lab, collected_at, value_text, unit, reference_range,
           note, source_document_id)
        values (${ctx.practiceId}, ${input.patientId}, ${ctx.memberId},
                ${input.labTestRef}, ${testName},
                ${input.performedByLab.trim()}, ${input.collectedAt}::date,
                ${input.valueText.trim()}, ${input.unit?.trim() || null},
                ${input.referenceRange?.trim() || null}, ${input.note?.trim() || null},
                ${input.sourceDocumentId ?? null})
        returning id
      `)) as unknown as { id: string }[],
  );
  return { ok: true, resultId: rows[0].id };
}

// The 🔴 per-value gate. Returns what TASK-094's notification needs (the
// patient), so the caller can trigger the availability nudge AFTER the
// human confirmation — never before.
export async function confirmLabResultForContext(
  ctx: PracticeContext,
  params: { resultId: string },
): Promise<
  | { ok: true; patientId: string }
  | { ok: false; error: LabResultFailure }
> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_result.write",
      resourceTable: "tier2.lab_results",
      resourceId: params.resultId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.lab_results
        set status = 'confirmed', confirmed_at = now()
        where id = ${params.resultId}
          and physician_id = ${ctx.memberId}
          and status = 'draft'
        returning patient_id
      `)) as unknown as { patient_id: string }[],
  );
  if (rows.length === 0) {
    return failure("GONE", "Rezultatul nu există, nu vă aparține sau e deja confirmat.");
  }
  return { ok: true, patientId: rows[0].patient_id };
}

export type LabResultView = {
  id: string;
  testName: string;
  performedByLab: string;
  collectedAt: string;
  valueText: string;
  unit: string | null;
  referenceRange: string | null;
  note: string | null;
  status: string;
  confirmedAt: string | null;
};

export async function listPatientLabResultsForContext(
  ctx: PracticeContext,
  params: { patientId: string },
): Promise<LabResultView[]> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_result.read",
      resourceTable: "tier2.lab_results",
      patientId: params.patientId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id, test_name, performed_by_lab, collected_at, value_text,
               unit, reference_range, note, status, confirmed_at
        from tier2.lab_results
        where patient_id = ${params.patientId}
          and physician_id = ${ctx.memberId}
        order by collected_at desc, created_at desc
        limit 200
      `)) as unknown as {
        id: string;
        test_name: string;
        performed_by_lab: string;
        collected_at: string | Date;
        value_text: string;
        unit: string | null;
        reference_range: string | null;
        note: string | null;
        status: string;
        confirmed_at: string | Date | null;
      }[],
  );
  return rows.map((r) => ({
    id: r.id,
    testName: r.test_name,
    performedByLab: r.performed_by_lab,
    collectedAt: new Date(r.collected_at).toISOString().slice(0, 10),
    valueText: r.value_text,
    unit: r.unit,
    referenceRange: r.reference_range,
    note: r.note,
    status: r.status,
    confirmedAt: r.confirmed_at ? new Date(r.confirmed_at).toISOString() : null,
  }));
}

// Catalogue search for the entry combobox (tier1, non-PHI).
export async function searchLabCatalogue(
  q: string,
  limit = 15,
): Promise<{ id: string; name: string; category: string | null }[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const like = `%${term}%`;
  return (await db1.execute(sql`
    select id, name, category from tier1.lab_tests
    where active = true and (name ilike ${like} or category ilike ${like})
    order by name
    limit ${limit}
  `)) as unknown as { id: string; name: string; category: string | null }[];
}
