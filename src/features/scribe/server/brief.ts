import "server-only";

import { inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { icd10Codes } from "@/lib/db/tier1/schema";

// Pre-visit brief (TASK-089, vision § Out of Scope → early v2, ⚪
// safe-by-design per the HITL matrix): a recap composed ONLY from the
// physician's own CONFIRMED notes — never drafts, never transcripts, never
// model output. Deterministic v1 (no LLM): the last N confirmed visits with
// their dates, nomenclature diagnoses, and prescription lines. RLS already
// scopes notes to the treating physician; the query re-states it anyway.

const BRIEF_VISITS = 3;

export type BriefVisit = {
  confirmedAt: string;
  diagnoses: { code: string; label: string }[];
  prescriptions: { drug: string; dose: string | null }[];
  // The note's first non-empty text field (usually "motiv") — a one-line
  // reason-for-visit headline, confirmed content only.
  headline: string | null;
};

export type PreVisitBrief = { visits: BriefVisit[] };

function headlineFrom(fields: Record<string, unknown>): string | null {
  for (const value of Object.values(fields)) {
    if (typeof value === "string" && value.trim()) {
      const text = value.trim();
      return text.length > 160 ? `${text.slice(0, 157)}…` : text;
    }
  }
  return null;
}

// `limit` defaults to the 3-visit capture brief; the patient record's
// Fișa medicală / Tratamente tabs pass a larger one to show the whole
// confirmed history from the same query, RLS and audit path.
export async function getPreVisitBriefForContext(
  ctx: PracticeContext,
  params: { patientId: string; limit?: number },
): Promise<PreVisitBrief> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note.read",
      resourceTable: "tier2.notes",
      patientId: params.patientId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select n.confirmed_at, n.fields, n.icd10_codes,
               coalesce(
                 (select jsonb_agg(jsonb_build_object(
                     'drug', pl.commercial_name, 'dose', pl.dose)
                     order by pl.line_no)
                  from tier2.prescriptions rx
                  join tier2.prescription_line pl on pl.prescription_id = rx.id
                  where rx.note_id = n.id),
                 '[]'::jsonb
               ) as rx_lines
        from tier2.notes n
        where n.patient_id = ${params.patientId}
          and n.practice_id = ${ctx.practiceId}
          and n.physician_id = ${ctx.memberId}
        order by n.confirmed_at desc
        limit ${params.limit ?? BRIEF_VISITS}
      `)) as unknown as {
        confirmed_at: string | Date;
        fields: Record<string, unknown>;
        icd10_codes: string[];
        rx_lines: { drug: string; dose: string | null }[];
      }[],
  );
  if (rows.length === 0) return { visits: [] };

  // Diagnosis labels come from the tier1 nomenclature (non-PHI).
  const allCodes = [...new Set(rows.flatMap((r) => r.icd10_codes ?? []))];
  const labelRows = allCodes.length
    ? await db1
        .select({ code: icd10Codes.code, labelRo: icd10Codes.labelRo })
        .from(icd10Codes)
        .where(inArray(icd10Codes.code, allCodes))
    : [];
  const labelByCode = new Map(labelRows.map((r) => [r.code, r.labelRo]));

  return {
    visits: rows.map((r) => ({
      confirmedAt: new Date(r.confirmed_at).toISOString(),
      diagnoses: (r.icd10_codes ?? []).map((code) => ({
        code,
        label: labelByCode.get(code) ?? code,
      })),
      prescriptions: Array.isArray(r.rx_lines)
        ? r.rx_lines.filter((l) => typeof l.drug === "string" && l.drug)
        : [],
      headline: headlineFrom(r.fields ?? {}),
    })),
  };
}
