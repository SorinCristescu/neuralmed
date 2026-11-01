import "server-only";

import { sql } from "drizzle-orm";

import { sameMedication } from "@/features/medicines/medication-match";
import { lookupMedicine } from "@/features/medicines/server/resolve";
import type { CaptureFailure } from "@/features/scribe/server/capture";
import { validateMedicationLine } from "@/features/scribe/server/review";
import type { MedicationLine } from "@/lib/ai/extraction/extract";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// „Adaugă și la medicația curentă” (7.13, #179): a line of the physician's
// own visit goes into the patient's current medication (tier2.patient_medication).
//
// The physician writes it, so it is confirmed at once (confirmed_by = them),
// unlike a patient declaration, which waits for a clinician. source is
// 'prescription': it came from a visit. A drug already active in the record
// is not added twice (sameMedication — the same CIM, or the same name).
// Audited as patient_medication.write, like every other writer of the table.

export type AddCurrentResult =
  | { ok: true; added: boolean; name: string }
  | { ok: false; error: CaptureFailure };

export async function addLineToCurrentMedicationForContext(
  ctx: PracticeContext,
  params: { visitId: string; line: MedicationLine },
): Promise<AddCurrentResult> {
  const validated = validateMedicationLine(params.line);
  if (!validated.ok) return { ok: false, error: { code: "VALIDATION", message: validated.message } };
  let line = validated.line;
  let dci: string | null = null;
  if (line.cimCode) {
    // The client cannot invent a CIM; the stored name is the nomenclator's.
    const found = await lookupMedicine(line.cimCode);
    if (!found) {
      return { ok: false, error: { code: "VALIDATION", message: "Medicamentul selectat nu există în nomenclator." } };
    }
    line = { ...line, drug: found.commercialName };
    dci = found.dci;
  }

  const outcome = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient_medication.write", resourceTable: "tier2.patient_medication", resourceId: params.visitId },
    async (tx) => {
      // The physician's own visit only (RLS scopes visits to them as well).
      const visit = (await tx.execute(sql`
        select patient_id from tier2.visits
        where id = ${params.visitId} and physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as { patient_id: string }[];
      if (visit.length === 0) return null;
      const patientId = visit[0].patient_id;

      const active = (await tx.execute(sql`
        select cim_code, coalesce(free_text, cim_code) as name, dose
        from tier2.patient_medication
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId} and status = 'active'
      `)) as unknown as { cim_code: string | null; name: string; dose: string | null }[];
      if (active.some((m) => sameMedication({ drug: m.name, cimCode: m.cim_code, dose: m.dose }, line))) {
        return { added: false };
      }

      await tx.execute(sql`
        insert into tier2.patient_medication
          (patient_id, practice_id, cim_code, free_text, dci, dose, frequency,
           status, source, recorded_by, confirmed_by, confirmed_at)
        values (${patientId}, ${ctx.practiceId}, ${line.cimCode ?? null}, ${line.drug}, ${dci},
                ${line.dose}, ${line.frequency},
                'active', 'prescription', ${ctx.memberId}, ${ctx.memberId}, now())
      `);
      return { added: true };
    },
  );
  if (!outcome) return { ok: false, error: { code: "GONE", message: "Vizita nu există sau nu vă aparține." } };
  return { ok: true, added: outcome.added, name: line.drug };
}
