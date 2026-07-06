import { describe, expect, it } from "vitest";

import { parseFormSchema } from "@/features/forms/schema";

const field = (over: Record<string, unknown> = {}) => ({
  key: "tensiune_arteriala",
  label: "Tensiune arterială",
  type: "number",
  required: true,
  unit: "mmHg",
  ...over,
});

const valid = (fields: unknown[] = [field()]) => ({
  title: "Notă cardiologie",
  locale: "ro",
  fields,
});

describe("FormSchema contract", () => {
  it("accepts a kitchen-sink schema", () => {
    const result = parseFormSchema(
      valid([
        { key: "antecedente", label: "Antecedente", type: "section", required: false },
        field(),
        { key: "simptome", label: "Simptome", type: "textarea", required: false },
        {
          key: "durere",
          label: "Scară durere",
          type: "scale",
          required: true,
          options: [
            { value: "1", label: "1" },
            { value: "10", label: "10" },
          ],
        },
        {
          key: "diagnostic",
          label: "Diagnostic",
          type: "text",
          required: true,
          safetyType: "icd10",
          aiInstructions: "extract only if explicitly stated",
        },
        {
          key: "tratament",
          label: "Tratament",
          type: "textarea",
          required: false,
          safetyType: "medication",
        },
        { key: "data_control", label: "Data control", type: "date", required: false },
        {
          key: "trimitere",
          label: "Trimitere",
          type: "select",
          required: false,
          options: [{ value: "da", label: "Da" }],
        },
      ]),
    );
    expect(result.success).toBe(true);
  });

  it("rejects duplicate keys", () => {
    const result = parseFormSchema(valid([field(), field({ label: "Dublură" })]));
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("se repetă");
  });

  it("rejects non-snake_case keys", () => {
    for (const key of ["TensiuneArteriala", "1tensiune", "tensiune-arteriala", "_x"]) {
      expect(parseFormSchema(valid([field({ key })])).success).toBe(false);
    }
  });

  it("rejects empty labels", () => {
    expect(parseFormSchema(valid([field({ label: "  " })])).success).toBe(false);
  });

  it("rejects select without options", () => {
    const result = parseFormSchema(
      valid([field({ type: "select", unit: undefined })]),
    );
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("opțiuni");
  });

  it("rejects options on a text field and unit on a non-number field", () => {
    expect(
      parseFormSchema(
        valid([field({ type: "text", unit: undefined, options: [{ value: "a", label: "A" }] })]),
      ).success,
    ).toBe(false);
    expect(
      parseFormSchema(valid([field({ type: "text" })])).success, // unit stays mmHg
    ).toBe(false);
  });

  it("rejects a required section and an empty form", () => {
    expect(
      parseFormSchema(
        valid([field({ type: "section", required: true, unit: undefined })]),
      ).success,
    ).toBe(false);
    expect(parseFormSchema(valid([])).success).toBe(false);
  });

  it("rejects wrong locale and unknown safetyType", () => {
    expect(parseFormSchema({ ...valid(), locale: "en" }).success).toBe(false);
    expect(parseFormSchema(valid([field({ safetyType: "nuclear" })])).success).toBe(false);
  });
});
