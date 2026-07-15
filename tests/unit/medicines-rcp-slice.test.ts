import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { sliceSection45 } from "@/features/medicines/rcp/slice";

// RCP §4.5 slicing (brief §9.3): deterministic, byte-identical, no LLM. A
// malformed/unsliceable document sets slice_ok=false so the UI links the PDF.

const SECTION_45 = `4.5 Interacțiuni cu alte medicamente și alte forme de interacțiune

Administrarea concomitentă cu inhibitori de ECA poate crește riscul de
hiperkaliemie. Nu se recomandă asocierea cu litiu.`;

const RCP = `4.4 Atenționări și precauții speciale

Text despre precauții. Doza de 4.5 mg nu trebuie depășită (o mențiune inline
a lui 4.5 care NU este un titlu de secțiune).

${SECTION_45}

4.6 Fertilitatea, sarcina și alăptarea

Nu se administrează în timpul sarcinii.`;

describe("sliceSection45", () => {
  it("slices §4.5 byte-identically between the 4.5 and 4.6 headings", () => {
    const result = sliceSection45(RCP);
    expect(result.sliceOk).toBe(true);
    if (result.sliceOk) {
      expect(result.section).toBe(SECTION_45);
      // Verbatim: the exact official text, no normalisation.
      expect(result.section).toContain("hiperkaliemie");
      expect(result.section).not.toContain("4.6"); // boundary excluded
    }
  });

  it("does not mistake an inline '4.5 mg' for the section heading", () => {
    const result = sliceSection45(RCP);
    // The inline "4.5 mg" precedes the real heading; the slice must start at
    // the real §4.5 title, not the dosage mention.
    if (result.sliceOk) expect(result.section.startsWith("4.5 Interacțiuni")).toBe(true);
  });

  it("fails closed when the 4.6 boundary is missing (slice_ok=false)", () => {
    const truncated = `4.5 Interacțiuni cu alte medicamente\n\nText fără limită.`;
    const result = sliceSection45(truncated);
    expect(result.sliceOk).toBe(false);
  });

  it("fails closed on an empty document", () => {
    expect(sliceSection45("").sliceOk).toBe(false);
    expect(sliceSection45("   \n  ").sliceOk).toBe(false);
  });

  it("fails closed when §4.5 is absent entirely", () => {
    const result = sliceSection45("4.4 Precauții\n\nText.\n\n4.6 Sarcina\n\nText.");
    expect(result.sliceOk).toBe(false);
  });
});

// Structural invariants (brief §9.3, §2.11/§2.12, gate §12-F): assert on the
// SOURCE that the RCP path contains no model call and no medicine-pair
// cross-referencing. A grep-based test is the same spirit the brief prescribes.
describe("RCP path structural safety", () => {
  const rcpDir = fileURLToPath(new URL("../../src/features/medicines/rcp/", import.meta.url));
  const sources = readdirSync(rcpDir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => ({ f, text: readFileSync(rcpDir + f, "utf8") }));

  it("no RCP module imports an LLM/AI client (§9.3 — no model in the path)", () => {
    for (const { f, text } of sources) {
      expect(text, `${f} must not import an AI client`).not.toMatch(
        /@anthropic-ai|from ["']@\/lib\/ai|anthropic|openai|\.messages\.create/i,
      );
    }
  });

  it("no RCP module has a two-CIM-parameter signature (§2.12 — no cross-referencing)", () => {
    for (const { f, text } of sources) {
      // The shape of interaction checking is a function taking two CIM codes
      // as TYPED parameters (e.g. `(cimA: string, cimB: string)`). Match that
      // signature form specifically — not drizzle `eq(col, value)` calls.
      expect(text, `${f} must not declare two cim parameters`).not.toMatch(
        /cim\w*\s*:\s*\w+\s*,\s*\w*cim\w*\s*:/i,
      );
    }
  });

  it("no RCP module reaches into patient/prescription data (§2.12)", () => {
    for (const { f, text } of sources) {
      expect(text, `${f} must not touch tier2 / prescriptions / patient meds`).not.toMatch(
        /tier2|prescriptions|patientMed|medicationList|MedicationLine/i,
      );
    }
  });
});
