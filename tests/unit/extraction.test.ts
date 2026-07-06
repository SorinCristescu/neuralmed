import { describe, expect, it } from "vitest";

import type { FormField, FormSchema } from "../../src/features/forms/schema";
import { sanitizeEntry } from "../../src/lib/ai/extraction/extract";
import { buildExtractionTool } from "../../src/lib/ai/extraction/promptBuilder";

const TRANSCRIPT = "TA 150 cu 95. Continuă metoprolol 50 mg de două ori pe zi.";

const field = (overrides: Partial<FormField>): FormField =>
  ({
    key: "camp",
    label: "Câmp",
    type: "text",
    required: false,
    ...overrides,
  }) as FormField;

describe("buildExtractionTool", () => {
  const schema: FormSchema = {
    title: "Notă test",
    locale: "ro",
    fields: [
      field({ key: "sectiune", type: "section" }),
      field({ key: "motiv", type: "textarea", aiInstructions: "doar simptome" }),
      field({ key: "ta", type: "number", unit: "mmHg" }),
      field({
        key: "ritm",
        type: "select",
        options: [
          { value: "sinusal", label: "Sinusal" },
          { value: "fa", label: "FiA" },
        ],
      }),
      field({ key: "diagnostic", type: "text", safetyType: "icd10" }),
      field({ key: "tratament", type: "textarea", safetyType: "medication" }),
    ],
  };

  it("mirrors field types, skips sections, forces the entry shape", () => {
    const tool = buildExtractionTool(schema);
    const fields = (tool.input_schema.properties as Record<string, never>)[
      "fields"
    ] as {
      properties: Record<string, { properties: Record<string, unknown>; description: string }>;
      required: string[];
    };

    expect(fields.required).toEqual(["motiv", "ta", "ritm", "diagnostic", "tratament"]);
    expect(fields.properties.sectiune).toBeUndefined();
    expect(fields.properties.motiv.description).toContain("doar simptome");

    const ritmValue = fields.properties.ritm.properties.value as { enum: unknown[] };
    expect(ritmValue.enum).toEqual(["sinusal", "fa", null]);

    const icdValue = fields.properties.diagnostic.properties.value as {
      description: string;
    };
    expect(icdValue.description).toContain("NICIODATĂ coduri");

    const medValue = fields.properties.tratament.properties.value as {
      items: { required: string[] };
    };
    expect(medValue.items.required).toEqual(["drug", "dose", "frequency", "duration"]);

    for (const key of fields.required) {
      expect(
        (fields.properties[key] as { required?: string[] }).required,
      ).toEqual(["value", "confidence", "evidence"]);
    }
  });
});

describe("sanitizeEntry — never invent", () => {
  const entry = (value: unknown, confidence = 0.9, evidence: string | null = null) => ({
    value,
    confidence,
    evidence,
  });

  it("nulls values outside a select's options", () => {
    const f = field({
      type: "select",
      options: [{ value: "sinusal", label: "Sinusal" }],
    });
    expect(sanitizeEntry(f, entry("galopant"), TRANSCRIPT).value).toBeNull();
    expect(sanitizeEntry(f, entry("sinusal"), TRANSCRIPT).value).toBe("sinusal");
  });

  it("coerces numbers to decimal strings and rejects junk", () => {
    const f = field({ type: "number" });
    expect(sanitizeEntry(f, entry(150), TRANSCRIPT).value).toBe("150");
    expect(sanitizeEntry(f, entry("36,6"), TRANSCRIPT).value).toBe("36,6");
    expect(sanitizeEntry(f, entry("mult"), TRANSCRIPT).value).toBeNull();
  });

  it("strips ICD codes from icd10 search terms, incl. smuggled ones (FR-013)", () => {
    const f = field({ safetyType: "icd10" });
    const result = sanitizeEntry(
      f,
      entry([
        "fibrilație atrială",
        "I48",
        "E11.9",
        "fibrilație atrială (I48)",
        "i48,1 flutter",
        "hipertensiune I10 esențială",
      ]),
      TRANSCRIPT,
    );
    expect(result.value).toEqual([
      "fibrilație atrială",
      "fibrilație atrială",
      "flutter",
      "hipertensiune esențială",
    ]);
  });

  it("drops malformed medication lines, keeps structured ones", () => {
    const f = field({ safetyType: "medication" });
    const result = sanitizeEntry(
      f,
      entry([
        { drug: "metoprolol", dose: "50 mg", frequency: "de 2 ori pe zi", duration: null },
        { dose: "5 mg" }, // no drug — dropped
        "aspirin", // not an object — dropped
      ]),
      TRANSCRIPT,
    );
    expect(result.value).toEqual([
      { drug: "metoprolol", dose: "50 mg", frequency: "de 2 ori pe zi", duration: null },
    ]);
  });

  it("nulls fabricated evidence (not a verbatim substring)", () => {
    const f = field({ type: "textarea" });
    const fabricated = sanitizeEntry(
      f,
      entry("ceva", 0.8, "pacientul acuză dureri toracice severe"),
      TRANSCRIPT,
    );
    expect(fabricated.evidence).toBeNull();
    const verbatim = sanitizeEntry(f, entry("ceva", 0.8, "TA 150 cu 95"), TRANSCRIPT);
    expect(verbatim.evidence).toBe("TA 150 cu 95");
  });

  it("nulls trivially short evidence even when verbatim", () => {
    const f = field({ type: "textarea" });
    const short = sanitizeEntry(f, entry("ceva", 0.8, "TA "), TRANSCRIPT);
    expect(short.evidence).toBeNull();
  });

  it("sanitizes checkbox and date shapes", () => {
    const cb = field({ type: "checkbox" });
    expect(sanitizeEntry(cb, entry(true), TRANSCRIPT).value).toBe(true);
    expect(sanitizeEntry(cb, entry("da"), TRANSCRIPT).value).toBeNull();
    const dt = field({ type: "date" });
    expect(sanitizeEntry(dt, entry("2026-08-01"), TRANSCRIPT).value).toBe("2026-08-01");
    expect(sanitizeEntry(dt, entry("peste o lună"), TRANSCRIPT).value).toBeNull();
  });

  it("clamps confidence and defaults missing entries to empty-pending", () => {
    const f = field({ type: "text" });
    expect(sanitizeEntry(f, entry("x", 7), TRANSCRIPT).confidence).toBe(1);
    expect(sanitizeEntry(f, undefined, TRANSCRIPT)).toEqual({
      value: null,
      confidence: 0,
      evidence: null,
      status: "pending",
    });
  });

  it("every sanitized entry is status pending", () => {
    const f = field({ type: "text" });
    expect(sanitizeEntry(f, entry("ok"), TRANSCRIPT).status).toBe("pending");
  });
});
