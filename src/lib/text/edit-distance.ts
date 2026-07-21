import type {
  ExtractedField,
  Icd10Selection,
  MedicationLine,
} from "@/lib/ai/extraction/extract";

// FR-014 edit-distance instrumentation. At confirmation we compare the AI's
// ORIGINAL draft value against the physician's FINAL confirmed value, per
// field and in aggregate, and store the result on note_drafts.edit_distance.
// It feeds the "% of drafts confirmed without major edits" report — the
// primary product-quality metric — so it must be a stable, content-based
// distance, not a UI concern.

// Classic Levenshtein (two-row DP, O(min(a,b)) memory). Character-level: the
// metric asks "how much did the physician change the text", and characters
// are the finest honest unit across free text, doses, and code labels.
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  // Keep the shorter string as the inner (column) dimension.
  if (a.length > b.length) [a, b] = [b, a];

  let prev = Array.from({ length: a.length + 1 }, (_, i) => i);
  let curr = new Array<number>(a.length + 1);
  for (let j = 1; j <= b.length; j++) {
    curr[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[i] = Math.min(
        prev[i] + 1, // deletion
        curr[i - 1] + 1, // insertion
        prev[i - 1] + cost, // substitution
      );
    }
    [prev, curr] = [curr, prev];
  }
  return prev[a.length];
}

// Canonical, locale-neutral text for a note-draft field value, so the same
// clinical content always yields the same string regardless of how the UI
// renders it. Used ONLY for the distance metric — never shown to a user.
export function canonicalFieldText(value: ExtractedField["value"]): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "da" : "nu";
  if (!Array.isArray(value) || value.length === 0) return "";
  const first = value[0];
  if (typeof first === "string") return (value as string[]).join(", ");
  if (first !== null && typeof first === "object" && "code" in first) {
    return (value as Icd10Selection[])
      .map((s) => `${s.code} ${s.name}`)
      .join("; ");
  }
  return (value as MedicationLine[])
    .map((l) =>
      [l.drug, l.dose, l.frequency, l.duration].filter(Boolean).join(" "),
    )
    .join("; ");
}

export type FieldEditDistance = {
  distance: number;
  aiLength: number;
  finalLength: number;
};

export type EditDistanceReport = {
  fields: Record<string, FieldEditDistance>;
  aggregate: FieldEditDistance;
};

// Per-field + aggregate distance between the AI's original value (aiValue if
// the field was edited, else the still-current value) and the final value.
// `finalTextByKey` lets the caller override the final text where the persisted
// entry.value isn't the confirmed shape (e.g. medication: rejected lines are
// dropped from the note, so the final text is the non-rejected lines only).
export function computeEditDistance(
  entries: Record<string, ExtractedField & { aiValue?: ExtractedField["value"] }>,
  keys: string[],
  finalTextByKey: Record<string, string> = {},
): EditDistanceReport {
  const fields: Record<string, FieldEditDistance> = {};
  let aggDistance = 0;
  let aggAi = 0;
  let aggFinal = 0;

  for (const key of keys) {
    const entry = entries[key];
    if (!entry) continue;
    const aiText = canonicalFieldText(
      entry.aiValue === undefined ? entry.value : entry.aiValue,
    );
    const finalText =
      key in finalTextByKey
        ? finalTextByKey[key]
        : entry.status === "rejected"
          ? "" // a rejected field was discarded from the note
          : canonicalFieldText(entry.value);
    const distance = levenshtein(aiText, finalText);
    fields[key] = {
      distance,
      aiLength: aiText.length,
      finalLength: finalText.length,
    };
    aggDistance += distance;
    aggAi += aiText.length;
    aggFinal += finalText.length;
  }

  return {
    fields,
    aggregate: { distance: aggDistance, aiLength: aggAi, finalLength: aggFinal },
  };
}

// TASK-081: the PostHog magic-moment bucket. Thresholds mirror the
// extraction-quality report (reports.ts): unchanged = zero aggregate
// distance; significant = distance > 30% of the AI text length.
export function editDistanceBucket(
  aggregate: { distance: number; aiLength: number } | null | undefined,
): "unchanged" | "light" | "significant" | "unknown" {
  if (!aggregate || typeof aggregate.distance !== "number") return "unknown";
  if (aggregate.distance === 0) return "unchanged";
  const ratio =
    aggregate.aiLength > 0 ? aggregate.distance / aggregate.aiLength : 1;
  return ratio > 0.3 ? "significant" : "light";
}
