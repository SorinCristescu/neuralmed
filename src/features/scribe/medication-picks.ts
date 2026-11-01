// The medicines a physician picks while recording (7.13 b, #179) join the
// scribe's extraction before the draft reaches review. Pure: the pipeline
// calls it inside its save transaction, the tests call it directly.
//
//   - a pick the scribe also found stays ONE line: the pick's data (it is
//     bound to the nomenclator) with the scribe's details only where the pick
//     has none. If any detail came from the scribe, the line still waits for
//     the physician's confirmation; otherwise it is theirs ("edited").
//   - a pick the scribe missed is appended as the physician's own line, like
//     „+ Adaugă medicament” at review.
//   - aiValue keeps exactly what the scribe proposed, so the edit-distance
//     metric (FR-014) never credits the scribe with the physician's picks.

import { sameMedication } from "@/features/medicines/medication-match";
import type { ExtractedField, MedicationLine } from "@/lib/ai/extraction/extract";
import type { ReviewFieldEntry, ReviewFieldStatus } from "@/features/scribe/server/review";

type LineStatus = ReviewFieldStatus;

const DETAILS = ["dose", "frequency", "duration"] as const;

function fieldStatus(statuses: LineStatus[]): LineStatus {
  if (statuses.length === 0 || statuses.some((s) => s === "pending")) return "pending";
  return statuses.some((s) => s === "edited") ? "edited" : "confirmed";
}

export function mergePicksIntoField(
  extracted: ExtractedField,
  picks: MedicationLine[],
): ReviewFieldEntry {
  if (picks.length === 0) return extracted;
  const ai = Array.isArray(extracted.value) ? (extracted.value as MedicationLine[]) : [];
  const lines: MedicationLine[] = ai.map((l) => ({ ...l }));
  const statuses: LineStatus[] = ai.map(() => "pending");

  for (const pick of picks) {
    const i = lines.findIndex((l) => sameMedication(l, pick));
    if (i === -1) {
      lines.push({ ...pick });
      statuses.push("edited");
      continue;
    }
    // Already merged an identical pick into a physician line: nothing to add.
    const base = lines[i];
    const merged: MedicationLine = { ...base, drug: pick.drug, cimCode: pick.cimCode ?? base.cimCode ?? null };
    let fromScribe = false;
    for (const k of DETAILS) {
      if (pick[k]) merged[k] = pick[k];
      else if (base[k]) {
        merged[k] = base[k];
        // A detail the scribe proposed (not one an earlier pick brought).
        fromScribe ||= statuses[i] === "pending" && i < ai.length && ai[i][k] === base[k];
      } else merged[k] = null;
    }
    lines[i] = merged;
    statuses[i] = fromScribe ? "pending" : "edited";
  }

  return {
    ...extracted,
    value: lines.length > 0 ? lines : null,
    aiValue: extracted.value,
    lineStatuses: statuses,
    status: fieldStatus(statuses),
  };
}

/**
 * The extraction with the picks merged into the template's FIRST medication
 * field (the one /medications?visit= and review use too). A template with no
 * medication field leaves the extraction as it is.
 */
export function applyPicks<F extends ExtractedField | ReviewFieldEntry>(
  schema: { fields: { key: string; safetyType?: string | null }[] },
  fields: Record<string, F>,
  picks: MedicationLine[],
): Record<string, F | ReviewFieldEntry> {
  if (picks.length === 0) return fields;
  const key = schema.fields.find((f) => f.safetyType === "medication")?.key;
  if (!key) return fields;
  const extracted: ExtractedField = fields[key] ?? { value: null, confidence: 0, evidence: null, status: "pending" };
  return { ...fields, [key]: mergePicksIntoField(extracted, picks) };
}
