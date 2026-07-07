import { describe, expect, it } from "vitest";

import { validateEditValue } from "@/features/scribe/server/review";
import type { FormField } from "@/features/forms/schema";

// TASK-040: the physician-edit validator — the review UI must never be able
// to persist a value the note renderer cannot show (mirrors the extraction
// sanitizer's shapes).

const f = (over: Partial<FormField>): FormField =>
  ({
    key: "camp",
    label: "Câmp",
    type: "text",
    required: false,
    ...over,
  }) as FormField;

describe("validateEditValue", () => {
  it("null clears any field", () => {
    expect(validateEditValue(f({}), null)).toEqual({ ok: true, value: null });
  });

  it("text trims; empty text becomes null", () => {
    expect(validateEditValue(f({}), "  puls neregulat ")).toEqual({
      ok: true,
      value: "puls neregulat",
    });
    expect(validateEditValue(f({}), "   ")).toEqual({ ok: true, value: null });
    expect(validateEditValue(f({}), 42).ok).toBe(false);
  });

  it("number accepts decimal strings only", () => {
    expect(validateEditValue(f({ type: "number" }), "150")).toEqual({
      ok: true,
      value: "150",
    });
    expect(validateEditValue(f({ type: "number" }), "9,5").ok).toBe(true);
    expect(validateEditValue(f({ type: "number" }), "o sută").ok).toBe(false);
  });

  it("date demands ISO format", () => {
    expect(validateEditValue(f({ type: "date" }), "2026-08-01").ok).toBe(true);
    expect(validateEditValue(f({ type: "date" }), "01.08.2026").ok).toBe(false);
  });

  it("select/multiselect enforce the schema's options", () => {
    const sel = f({
      type: "select",
      options: [
        { value: "sinusal", label: "Sinusal" },
        { value: "fibrilatie", label: "Fibrilație" },
      ],
    });
    expect(validateEditValue(sel, "sinusal").ok).toBe(true);
    expect(validateEditValue(sel, "inventat").ok).toBe(false);

    const multi = f({ type: "multiselect", options: sel.options });
    expect(validateEditValue(multi, ["sinusal"]).ok).toBe(true);
    expect(validateEditValue(multi, ["sinusal", "altceva"]).ok).toBe(false);
    // Empty selection = no value.
    expect(validateEditValue(multi, [])).toEqual({ ok: true, value: null });
  });

  it("checkbox wants a boolean", () => {
    expect(validateEditValue(f({ type: "checkbox" }), true).ok).toBe(true);
    expect(validateEditValue(f({ type: "checkbox" }), "da").ok).toBe(false);
  });

  it("safety-typed fields refuse the generic edit path (TASK-041 owns them)", () => {
    const icd = f({ safetyType: "icd10" });
    const med = f({ type: "textarea", safetyType: "medication" });
    expect(validateEditValue(icd, "I48").ok).toBe(false);
    expect(validateEditValue(med, "metoprolol").ok).toBe(false);
    // red_flag is a plain boolean safety marker — generic path allowed.
    const flag = f({ type: "checkbox", safetyType: "red_flag" });
    expect(validateEditValue(flag, true).ok).toBe(true);
  });
});
