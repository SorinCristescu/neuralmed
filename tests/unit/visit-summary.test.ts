import { describe, expect, it } from "vitest";

import {
  buildSummaryUserMessage,
  summaryIsGrounded,
  SUMMARY_SYSTEM,
} from "@/lib/ai/prompts/summary";
import { noteFieldsToSummaryInput } from "@/inngest/generate-visit-summary";
import type { FormField } from "@/features/forms/schema";

// TASK-058 (FR-024): the summary prompt carries ONLY confirmed note content,
// and the groundedness backstop rejects any output whose numbers the note
// does not contain.

const FIELDS: FormField[] = [
  { key: "sect", label: "Examen", type: "section", required: false },
  { key: "motiv", label: "Motivul vizitei", type: "text", required: true },
  {
    key: "fumator",
    label: "Fumător",
    type: "checkbox",
    required: false,
  },
  {
    key: "severitate",
    label: "Severitate",
    type: "select",
    required: false,
    options: [
      { value: "low", label: "Ușoară" },
      { value: "high", label: "Severă" },
    ],
  },
  {
    key: "tensiune",
    label: "Tensiune sistolică",
    type: "number",
    required: false,
    unit: "mmHg",
  },
  {
    key: "tratament",
    label: "Tratament",
    type: "textarea",
    required: false,
    safetyType: "medication",
  },
  {
    key: "diagnostic",
    label: "Diagnostic",
    type: "text",
    required: false,
    safetyType: "icd10",
  },
];

const NOTE = {
  motiv: "durere toracică la efort",
  fumator: true,
  severitate: "high",
  tensiune: "145",
  tratament: [
    { drug: "Bisoprolol", dose: "5mg", frequency: "1/zi", duration: "30 zile" },
  ],
  diagnostic: [{ code: "I20.9", name: "Angină pectorală" }],
  necompletat: "", // empty → dropped
};

describe("noteFieldsToSummaryInput", () => {
  it("flattens confirmed values in schema order, skipping sections and empties", () => {
    const input = noteFieldsToSummaryInput(FIELDS, NOTE);
    expect(input.map((f) => f.label)).toEqual([
      "Motivul vizitei",
      "Fumător",
      "Severitate",
      "Tensiune sistolică",
      "Tratament",
      "Diagnostic",
    ]);
    const byLabel = Object.fromEntries(input.map((f) => [f.label, f.value]));
    expect(byLabel["Fumător"]).toBe("Da");
    expect(byLabel["Severitate"]).toBe("Severă"); // option label, not value
    expect(byLabel["Tensiune sistolică"]).toBe("145 mmHg");
    expect(byLabel["Tratament"]).toBe("Bisoprolol, 5mg, 1/zi, 30 zile");
    expect(byLabel["Diagnostic"]).toBe("Angină pectorală (I20.9)");
  });

  it("user message contains exactly the note lines; system forbids new claims", () => {
    const input = noteFieldsToSummaryInput(FIELDS, NOTE);
    const msg = buildSummaryUserMessage(input);
    expect(msg).toContain("Motivul vizitei: durere toracică la efort");
    expect(msg).toContain("Tratament: Bisoprolol, 5mg, 1/zi, 30 zile");
    expect(SUMMARY_SYSTEM).toContain("DOAR informațiile din câmpurile primite");
    expect(SUMMARY_SYSTEM).toContain("Nu modifica doze");
  });
});

describe("summaryIsGrounded", () => {
  const input = noteFieldsToSummaryInput(FIELDS, NOTE);

  it("accepts a summary whose numbers all come from the note", () => {
    const ok =
      "Ați fost consultat pentru durere toracică. Tensiunea a fost 145 mmHg. " +
      "Tratament: Bisoprolol 5mg, o dată pe zi, 30 zile.";
    expect(summaryIsGrounded(ok, input)).toBe(true);
  });

  it("rejects a summary that invents a number (dose drift)", () => {
    const bad = "Luați Bisoprolol 10mg o dată pe zi, 30 zile.";
    expect(summaryIsGrounded(bad, input)).toBe(false);
  });

  it("a number-free summary is trivially grounded", () => {
    expect(summaryIsGrounded("Totul este în regulă.", input)).toBe(true);
  });
});
