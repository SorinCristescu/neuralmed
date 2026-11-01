import "server-only";

import { sql } from "drizzle-orm";

import { sameMedication } from "@/features/medicines/medication-match";
import { lookupMedicine } from "@/features/medicines/server/resolve";
import type { CaptureFailure } from "@/features/scribe/server/capture";
import { validateMedicationLine } from "@/features/scribe/server/review";
import type { MedicationLine } from "@/lib/ai/extraction/extract";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, type Tier2Tx } from "@/lib/db/session";

// „Caută medicament” during a recording (7.13 b, #179): medicines the
// physician saves on the visit (tier2.visit_medication_pick, 0141). They
// survive a reload and are merged with the scribe's extraction when the
// pipeline saves the draft (medication-picks.ts).
//
// Picks are accepted only while the visit is in_progress: once recording
// ends the pipeline may already have read them, and a later pick would be
// silently lost. After that, medicines are added at review.

export type VisitPick = MedicationLine & { id: string };

type PickRow = {
  id: string;
  cim_code: string | null;
  drug: string;
  dose: string | null;
  frequency: string | null;
  duration: string | null;
};

const toPick = (r: PickRow): VisitPick => ({
  id: r.id,
  drug: r.drug,
  cimCode: r.cim_code,
  dose: r.dose,
  frequency: r.frequency,
  duration: r.duration,
});

const CLOSED: CaptureFailure = {
  code: "CONFLICT",
  message: "Înregistrarea s-a încheiat; adăugați medicamentele la revizuirea schiței.",
};

/** The open picks of a visit, oldest first. Inside a caller's transaction. */
export async function readVisitPicks(tx: Tier2Tx, visitId: string): Promise<VisitPick[]> {
  const rows = (await tx.execute(sql`
    select id, cim_code, drug, dose, frequency, duration
    from tier2.visit_medication_pick
    where visit_id = ${visitId} and removed_at is null
    order by created_at, id
  `)) as unknown as PickRow[];
  return rows.map(toPick);
}

/** Locks the physician's own visit row; its status, or null when not theirs. */
async function lockOwnVisit(tx: Tier2Tx, ctx: PracticeContext, visitId: string): Promise<string | null> {
  const rows = (await tx.execute(sql`
    select status from tier2.visits
    where id = ${visitId} and physician_id = ${ctx.memberId}
    for update
  `)) as unknown as { status: string }[];
  return rows[0]?.status ?? null;
}

export async function listVisitPicksForContext(ctx: PracticeContext, visitId: string): Promise<VisitPick[]> {
  return runWithAuditedPracticeContext(
    ctx,
    { action: "note_draft.read", resourceTable: "tier2.visit_medication_pick", resourceId: visitId },
    (tx) => readVisitPicks(tx, visitId),
  );
}

export async function addVisitPickForContext(
  ctx: PracticeContext,
  params: { visitId: string; line: MedicationLine },
): Promise<{ ok: true; picks: VisitPick[] } | { ok: false; error: CaptureFailure }> {
  const validated = validateMedicationLine(params.line);
  if (!validated.ok) return { ok: false, error: { code: "VALIDATION", message: validated.message } };
  let line = validated.line;
  if (line.cimCode) {
    const found = await lookupMedicine(line.cimCode);
    if (!found) {
      return { ok: false, error: { code: "VALIDATION", message: "Medicamentul selectat nu există în nomenclator." } };
    }
    line = { ...line, drug: found.commercialName };
  }

  const result = await runWithAuditedPracticeContext(
    ctx,
    { action: "note_draft.write", resourceTable: "tier2.visit_medication_pick", resourceId: params.visitId },
    async (tx) => {
      const status = await lockOwnVisit(tx, ctx, params.visitId);
      if (status === null) return "gone" as const;
      if (status !== "in_progress") return "closed" as const;
      const picks = await readVisitPicks(tx, params.visitId);
      // The same medicine twice is one pick.
      if (picks.some((p) => sameMedication(p, line))) return picks;
      await tx.execute(sql`
        insert into tier2.visit_medication_pick
          (visit_id, practice_id, physician_id, cim_code, drug, dose, frequency, duration)
        values (${params.visitId}, ${ctx.practiceId}, ${ctx.memberId}, ${line.cimCode ?? null},
                ${line.drug}, ${line.dose}, ${line.frequency}, ${line.duration})
      `);
      return readVisitPicks(tx, params.visitId);
    },
  );
  if (result === "gone") return { ok: false, error: { code: "GONE", message: "Vizita nu există sau nu vă aparține." } };
  if (result === "closed") return { ok: false, error: CLOSED };
  return { ok: true, picks: result };
}

export async function removeVisitPickForContext(
  ctx: PracticeContext,
  params: { visitId: string; pickId: string },
): Promise<{ ok: true; picks: VisitPick[] } | { ok: false; error: CaptureFailure }> {
  const result = await runWithAuditedPracticeContext(
    ctx,
    { action: "note_draft.write", resourceTable: "tier2.visit_medication_pick", resourceId: params.visitId },
    async (tx) => {
      const status = await lockOwnVisit(tx, ctx, params.visitId);
      if (status === null) return "gone" as const;
      if (status !== "in_progress") return "closed" as const;
      await tx.execute(sql`
        update tier2.visit_medication_pick set removed_at = now()
        where id = ${params.pickId} and visit_id = ${params.visitId} and removed_at is null
      `);
      return readVisitPicks(tx, params.visitId);
    },
  );
  if (result === "gone") return { ok: false, error: { code: "GONE", message: "Vizita nu există sau nu vă aparține." } };
  if (result === "closed") return { ok: false, error: CLOSED };
  return { ok: true, picks: result };
}
