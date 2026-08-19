import type { FormField, FormSchema } from "@/features/forms/schema";
import type { MedicationLine } from "@/lib/ai/extraction/extract";
import type { ReviewFieldEntry } from "@/features/scribe/server/review";

// The single note-confirmation gate (TASK-040/042), shared by the review UI
// (ReviewView: enables "Confirmă nota" + the unresolved banner) and the
// server (confirm.ts: authoritative re-check). Keeping it one pure function
// of (schema, fields) is what stops the button and the server from ever
// disagreeing. Pure + type-only imports, so it is safe on the client.

export function isMedicationLines(v: unknown): v is MedicationLine[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    typeof v[0] === "object" &&
    v[0] !== null &&
    "drug" in (v[0] as object)
  );
}

// ---------------------------------------------------------------------------
// Per-field action guards (FR-012 / FR-013) — audit R-2.
//
// These rules previously existed THREE TIMES each: the server enforcement in
// scribe/server/review.ts, and two client mirrors in ReviewView.tsx and
// FieldReview.tsx. Each site carried a comment saying it mirrored the others,
// which is the honest version of the problem — and the copies had already
// drifted apart in wording ("termenii propuși de AI nu se pot confirma direct"
// vs "termenii AI nu se confirmă direct"), so the physician saw a different
// sentence depending on which button they pressed.
//
// One predicate, imported by both sides. This is the pattern evaluateReviewGate
// below already established and that the confirm/reject/edit guards were never
// given — "what stops the button and the server from ever disagreeing".
//
// ⚠️ THIS DOES NOT REPLACE THE SERVER CHECK. The server still calls it and
// still refuses; the client calls it only to avoid a pointless round-trip and
// to show the same message. A client that skipped the call changes nothing
// about what the server accepts.
// ---------------------------------------------------------------------------

export type FieldAction = "confirm" | "reject" | "edit";

export type ActionGuard = { blocked: true; message: string } | { blocked: false };

const ALLOWED: ActionGuard = { blocked: false };

/** True when an icd10 field still holds raw AI search terms rather than picks. */
function hasRawIcd10Terms(value: unknown): boolean {
  return Array.isArray(value) && value.some((v) => typeof v === "string");
}

/** True when a medication field holds extracted lines (any, confirmed or not). */
function hasMedicationValue(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

/**
 * May this action be taken on this field, given its current value?
 *
 * The safety rules, stated once:
 *  - a medication field is confirmed and rejected PER LINE — no field-level
 *    action exists, because one would either discard every extracted drug at
 *    once or mark them all confirmed without anyone reading them;
 *  - an icd10 field cannot be confirmed while it still holds the AI's search
 *    terms — a diagnosis code enters the record only by nomenclature selection;
 *  - neither is edited through the generic text editor; they have dedicated
 *    components precisely so the catalogue binding cannot be bypassed.
 */
export function checkFieldAction(
  field: Pick<FormField, "safetyType">,
  value: unknown,
  action: FieldAction,
): ActionGuard {
  const isMedication = field.safetyType === "medication";
  const isIcd10 = field.safetyType === "icd10";

  if (action === "edit") {
    if (isMedication || isIcd10) {
      return {
        blocked: true,
        message:
          "Acest câmp se modifică prin componenta dedicată, nu ca text liber.",
      };
    }
    return ALLOWED;
  }

  if (isMedication && hasMedicationValue(value)) {
    return {
      blocked: true,
      message:
        action === "confirm"
          ? "Confirmați fiecare medicament individual."
          : "Respingeți fiecare medicament individual.",
    };
  }

  if (action === "confirm" && isIcd10 && hasRawIcd10Terms(value)) {
    return {
      blocked: true,
      message:
        "Alegeți diagnosticul din nomenclatorul ICD-10 — termenii propuși de AI nu se pot confirma direct.",
    };
  }

  return ALLOWED;
}

export type ReviewGate = {
  requiredUnresolved: FormField[];
  pendingMedicationLines: number;
  ok: boolean;
};

export function evaluateReviewGate(
  schema: FormSchema,
  fields: Record<string, ReviewFieldEntry>,
): ReviewGate {
  const reviewable = schema.fields.filter((f) => f.type !== "section");

  // A required field is resolved only by a confirmed/edited NON-NULL value.
  const requiredUnresolved = reviewable.filter((f) => {
    const e = fields[f.key];
    return (
      f.required &&
      (!e ||
        e.status === "pending" ||
        e.status === "rejected" ||
        e.value === null)
    );
  });

  // FR-012: every medication line needs its own confirmation.
  const pendingMedicationLines = reviewable.reduce((count, f) => {
    if (f.safetyType !== "medication") return count;
    const e = fields[f.key];
    if (!isMedicationLines(e?.value)) return count;
    return (
      count +
      (e.value as unknown[]).filter(
        (_, i) => (e.lineStatuses?.[i] ?? "pending") === "pending",
      ).length
    );
  }, 0);

  return {
    requiredUnresolved,
    pendingMedicationLines,
    ok: requiredUnresolved.length === 0 && pendingMedicationLines === 0,
  };
}
