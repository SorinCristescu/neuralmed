import { describe, expect, it } from "vitest";

import { applyPicks, mergePicksIntoField } from "@/features/scribe/medication-picks";
import type { ExtractedField, MedicationLine } from "@/lib/ai/extraction/extract";

// 7.13 b (#179): the medicines the physician picked while recording join what
// the scribe extracted, once each, before the draft reaches review.

const line = (drug: string, extra: Partial<MedicationLine> = {}): MedicationLine => ({
  drug,
  dose: null,
  frequency: null,
  duration: null,
  ...extra,
});
const field = (value: MedicationLine[] | null): ExtractedField => ({
  value,
  confidence: 0.9,
  evidence: "x",
  status: "pending",
});

describe("mergePicksIntoField", () => {
  it("leaves the extraction alone when nothing was picked", () => {
    const ai = field([line("Algocalmin")]);
    expect(mergePicksIntoField(ai, [])).toEqual(ai);
  });

  it("appends a pick the scribe missed, as the physician's own line", () => {
    const merged = mergePicksIntoField(field([line("Algocalmin")]), [
      line("Concor 5 mg", { cimCode: "W1", dose: "5 mg" }),
    ]);
    expect(merged.value).toEqual([line("Algocalmin"), line("Concor 5 mg", { cimCode: "W1", dose: "5 mg" })]);
    expect(merged.lineStatuses).toEqual(["pending", "edited"]);
    expect(merged.status).toBe("pending");
    // The metric scores the scribe on what IT proposed, not on the picks.
    expect(merged.aiValue).toEqual([line("Algocalmin")]);
  });

  it("keeps one line when the scribe found the picked drug, the pick's data first", () => {
    const merged = mergePicksIntoField(field([line("concor 5 MG", { frequency: "1/zi" })]), [
      line("Concor 5 mg", { cimCode: "W1", dose: "5 mg" }),
    ]);
    expect(merged.value).toEqual([line("Concor 5 mg", { cimCode: "W1", dose: "5 mg", frequency: "1/zi" })]);
    // A detail came from the scribe, so the line still needs a confirmation.
    expect(merged.lineStatuses).toEqual(["pending"]);
  });

  it("a matched line with nothing taken from the scribe counts as the physician's", () => {
    const merged = mergePicksIntoField(field([line("Concor 5 mg")]), [line("Concor 5 mg", { cimCode: "W1", dose: "5 mg" })]);
    expect(merged.lineStatuses).toEqual(["edited"]);
    expect(merged.status).toBe("edited");
  });

  it("fills an empty extraction with the picks", () => {
    const merged = mergePicksIntoField(field(null), [line("Concor", { cimCode: "W1" }), line("Concor", { cimCode: "W1" })]);
    expect(merged.value).toEqual([line("Concor", { cimCode: "W1" })]);
    expect(merged.lineStatuses).toEqual(["edited"]);
    expect(merged.status).toBe("edited");
    expect(merged.aiValue).toBeNull();
  });
});

describe("applyPicks", () => {
  const schema = { fields: [{ key: "plan" }, { key: "tratament", safetyType: "medication" }] };

  it("merges into the template's medication field", () => {
    const out = applyPicks(schema, { plan: field(null), tratament: field([line("A")]) }, [line("B")]);
    expect(out.tratament.value).toEqual([line("A"), line("B")]);
    expect(out.plan).toEqual(field(null));
  });

  it("creates the field when the extraction has none, and ignores templates without one", () => {
    expect(applyPicks(schema, {}, [line("B")]).tratament.value).toEqual([line("B")]);
    expect(applyPicks({ fields: [{ key: "plan" }] }, { plan: field(null) }, [line("B")])).toEqual({ plan: field(null) });
  });
});
