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
