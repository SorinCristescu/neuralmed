import "server-only";

import { sql } from "drizzle-orm";

import {
  renderDocument,
  type RenderContext,
  type RenderResult,
} from "@/features/documents/render";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import type { Tier2Tx } from "@/lib/db/session";

// Document issuing (W7-c, spec §5.4 :958-964, Phase F gate :1148).
//
// ── THE FOUR GENERATION RULES, AND WHERE EACH ONE LIVES ────────────────────
// §5.4 states four rules for every issued document. Each is enforced in ONE
// place, named here so a fifth document kind cannot quietly acquire its own
// interpretation of them:
//
//  1. "Generated only from confirmed content (visit.confirmed_at IS NOT NULL)"
//     → buildVisitContext() below. It reads tier2.notes and
//       tier2.visit_diagnosis — the SIGNED record — and refuses a visit with
//       no note. It never reads tier2.visit_note_field, which is the mutable
//       draft: rendering from that would put unreviewed text in a legal
//       document (the exact direction W4-d's split exists to prevent).
//
//  2. "🔴 Physician reviews and confirms before issuing"
//     → the DATABASE, not this module. 0067's
//       referral_letters_issue_requires_confirmation and its certificate twin
//       make status='issued' without a confirming physician unrepresentable.
//
//  3. "Rendered PDF is stored in patient_document, linked from the referral"
//     → the `document_id` FK added in 0067.
//
//  4. "Every issued document carries issuing physician, parafa, practice, date"
//     → the template's `required_fields`, validated by renderDocument().
//
// ── WHAT THIS MODULE DOES NOT DO ───────────────────────────────────────────
// ⚠️ It does not allocate a statutory series or number, for any document kind.
// The allocation scheme under the new PIAS is unpublished (state-platform-
// alignment.md §3.5). A practice RECORDS a number it was issued; nothing here
// invents one. A generated number would reconcile with nothing and would look
// exactly like a real one.
//
// ⚠️ It does not restyle a statutory form. §5.4: "the platform fills the
// official form and must not restyle it." issueGuard() below refuses to render
// an official form through a practice-authored template at all.

export type IssueFailure = {
  code: "GONE" | "VALIDATION" | "UNCONFIRMED" | "STATUTORY";
  message: string;
};

export type VisitDocumentContext = {
  patientId: string;
  /** From tier2, where it belongs — practiceIdentity() is tier1 and must not
   *  carry PHI. Every document template requires it. */
  patientName: string;
  patientBirthDate: string | null;
  visitId: string;
  /** The signed diagnoses, "J45.9 — Astm" style, from tier2.visit_diagnosis. */
  diagnoses: string;
  /** Confirmed note text, assembled from the signed jsonb snapshot. */
  clinicalSummary: string;
  visitDate: string;
};

/**
 * The confirmed-content context for a visit — rule 1.
 *
 * Returns null when the visit has no confirmed note. That is the whole gate:
 * a caller with no context cannot render, so "referrals generate only from
 * confirmed visits" needs no separate check anywhere downstream.
 */
export async function buildVisitContext(
  tx: Tier2Tx,
  visitId: string,
): Promise<VisitDocumentContext | null> {
  const notes = (await tx.execute(sql`
    select n.id, n.patient_id, n.visit_id, n.fields, n.confirmed_at,
           p.full_name, p.date_of_birth
    from tier2.notes n
    join tier2.patients p on p.id = n.patient_id
    where n.visit_id = ${visitId}
    limit 1
  `)) as unknown as {
    id: string;
    patient_id: string;
    visit_id: string;
    fields: Record<string, unknown>;
    confirmed_at: string | Date;
    full_name: string;
    date_of_birth: string | Date | null;
  }[];
  // No signed note ⇒ no document. tier2.notes rows are only created by
  // confirmNote, so the row's EXISTENCE is the confirmation.
  if (notes.length === 0) return null;
  const note = notes[0];

  // The queryable projection of the SIGNED diagnoses (W4-d). Read from here
  // rather than from note.icd10_codes because these rows carry the label and
  // the rank — a referral that says "J45.9" and not "Astm" is unreadable to
  // the colleague receiving it.
  const dx = (await tx.execute(sql`
    select icd10_code, icd10_label, rank
    from tier2.visit_diagnosis
    where visit_id = ${visitId}
    order by case when rank = 'principal' then 0 else 1 end, icd10_code
  `)) as unknown as { icd10_code: string; icd10_label: string; rank: string }[];

  return {
    patientId: note.patient_id,
    patientName: note.full_name,
    patientBirthDate: note.date_of_birth
      ? new Date(note.date_of_birth).toISOString().slice(0, 10)
      : null,
    visitId: note.visit_id,
    diagnoses: dx.map((d) => `${d.icd10_code} — ${d.icd10_label}`).join("; "),
    clinicalSummary: summarise(note.fields),
    visitDate: new Date(note.confirmed_at).toISOString().slice(0, 10),
  };
}

// The confirmed note as readable prose. Deliberately mechanical — label: value
// lines in schema order — because this text goes into a document a colleague
// reads as the issuing physician's own words. Anything cleverer here would be
// generated clinical content nobody confirmed.
function summarise(fields: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined || value === "") continue;
    lines.push(`${key}: ${renderValue(value)}`);
  }
  return lines.join("\n");
}

function renderValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((v) => {
        if (v && typeof v === "object") {
          const o = v as Record<string, unknown>;
          // A medication line or an ICD-10 selection.
          if ("drug" in o) {
            return [o.drug, o.dose, o.frequency, o.duration]
              .filter(Boolean)
              .join(" ");
          }
          if ("code" in o) return `${o.code} — ${o.name ?? ""}`.trim();
        }
        return String(v);
      })
      .join("; ");
  }
  if (typeof value === "boolean") return value ? "Da" : "Nu";
  return String(value);
}

export type IssuableTemplate = {
  id: string;
  kind: string;
  body: string;
  requiredFields: string[];
  isOfficialForm: boolean;
  /** NULL practice_id = platform-provided. */
  practiceId: string | null;
};

/**
 * Render a document, applying rule 1 and the statutory-layout rule.
 *
 * ⚠️ THE STATUTORY REFUSAL IS NOT A NICETY. §5.4 says a CNAS form's layout is
 * prescribed and the platform "must not restyle it". A practice-authored
 * template with is_official_form = true is a practice's own idea of what the
 * official form looks like — issuing from it produces a document that claims
 * statutory status and does not have it. Until the real layouts are published
 * (state-platform-alignment.md §3.5), the only safe answer is to refuse.
 */
export function issueGuard(
  template: IssuableTemplate,
  context: RenderContext,
): RenderResult | { ok: false; statutory: true; message: string } {
  if (template.isOfficialForm && template.practiceId !== null) {
    return {
      ok: false,
      statutory: true,
      message:
        "Formularele oficiale CNAS nu pot fi generate dintr-un șablon al cabinetului — " +
        "macheta este prescrisă și nu poate fi modificată.",
    };
  }
  return renderDocument({
    body: template.body,
    context,
    requiredFields: template.requiredFields,
  });
}

/**
 * The full issue path for one visit-derived document.
 *
 * Everything above composed in the order the rules require: confirmed content
 * first (so an unconfirmed visit fails before any template is loaded), then
 * the statutory check, then placeholder resolution.
 */
export async function renderForVisit(
  ctx: PracticeContext,
  params: {
    visitId: string;
    template: IssuableTemplate;
    /** Values the caller supplies: practice/physician identity, referral
     *  question, statutory numbers the practice was issued. */
    extra: RenderContext;
  },
): Promise<
  | { ok: true; body: string; context: VisitDocumentContext }
  | { ok: false; error: IssueFailure }
> {
  const visitContext = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note.read",
      resourceTable: "tier2.notes",
      resourceId: params.visitId,
    },
    (tx) => buildVisitContext(tx, params.visitId),
  );

  if (!visitContext) {
    return {
      ok: false,
      error: {
        code: "UNCONFIRMED",
        message:
          "Documentul se poate genera doar dintr-o consultație cu notă confirmată.",
      },
    };
  }

  const context: RenderContext = {
    "visit.date": visitContext.visitDate,
    "visit.diagnoses": visitContext.diagnoses,
    "visit.clinical_summary": visitContext.clinicalSummary,
    // PHI, from the same audited read as the note. Never sourced from tier1.
    "patient.full_name": visitContext.patientName,
    ...(visitContext.patientBirthDate
      ? { "patient.birth_date": visitContext.patientBirthDate }
      : {}),
    // Caller-supplied values win: a caller passing an explicit
    // {{visit.diagnoses}} is overriding the projection deliberately, and the
    // confirmed-content gate above has already run either way.
    ...params.extra,
  };

  const rendered = issueGuard(params.template, context);
  if (!rendered.ok) {
    return {
      ok: false,
      error: {
        code: "statutory" in rendered ? "STATUTORY" : "VALIDATION",
        message: rendered.message,
      },
    };
  }
  return { ok: true, body: rendered.body, context: visitContext };
}
