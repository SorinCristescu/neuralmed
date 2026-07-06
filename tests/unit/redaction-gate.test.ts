import { describe, expect, it } from "vitest";

import { RedactionGateError } from "../../src/lib/ai/client";
import {
  assertRedactedTranscript,
  isRedactedTranscript,
  redactionGate,
} from "../../src/lib/ai/redaction/gate";
import type { RedactionSpan } from "../../src/lib/ai/redaction/spans";

// TASK-037 Verify: "calling extraction with unredacted tier2 text throws."
// Extraction's input contract is assertRedactedTranscript — the brand is a
// module-private symbol, so no caller can forge a payload around the gate.
// Gate COMPOSITION is tested with stubbed NER/Haiku layers (no network);
// the full live pipeline runs in tests/isolation/redaction-gate.test.ts.

const RAW =
  "Pacientul Ion Popescu, CNP 1960315030019, tel 0722 123 456. " +
  "Soția, doamna Popescu, va reveni. Recomand atorvastatină 20 mg.";

// Stub layer 2: NER catches the full name only (realistic — the bare
// "Popescu" reference is exactly what the Haiku layer exists for).
const nerStub = async (): Promise<RedactionSpan[]> => [
  { start: 10, end: 21, kind: "person" }, // "Ion Popescu"
];

// Stub layer 3: Haiku reports the residual bare surname, verbatim.
const haikuStub = async (): Promise<RedactionSpan[]> => {
  // Spans are computed on the PARTIALLY redacted text by the real layer;
  // the gate only reads back the substrings, so a locate on any occurrence
  // is enough for the stub.
  return [{ start: 0, end: 0, kind: "person" }];
};

describe("redactionGate composition", () => {
  it("layers regex + NER + residuals into one consistent redaction", async () => {
    const result = await redactionGate(
      { rawText: RAW, practiceId: "test-practice" },
      {
        findPersonSpansFn: nerStub,
        findResidualSpansFn: async (partial) => {
          // Emulate Haiku: find the bare "Popescu" still visible in the
          // partially redacted text.
          const at = partial.indexOf("doamna Popescu");
          expect(at).toBeGreaterThan(-1);
          return [{ start: at + 7, end: at + 14, kind: "person" }];
        },
      },
    );

    expect(result.redactedText).not.toContain("Ion Popescu");
    expect(result.redactedText).not.toContain("Popescu");
    expect(result.redactedText).not.toContain("1960315030019");
    expect(result.redactedText).not.toContain("0722 123 456");
    // Clinical content untouched.
    expect(result.redactedText).toContain("atorvastatină 20 mg");
    // One consistent numbering across layers.
    expect(result.redactedText).toContain("[NUME_1]");
    expect(result.redactedText).toContain("[NUME_2]");
    expect(result.redactedText).toContain("[CNP_1]");
    expect(result.redactedText).toContain("[TELEFON_1]");
    // Reversible map.
    let restored = result.redactedText;
    for (const entry of result.map) {
      restored = restored.replaceAll(entry.placeholder, entry.original);
    }
    expect(restored).toBe(RAW);
  });

  it("keeps eponymous clinical terms NER mistakes for persons (Holter, Doppler)", async () => {
    const raw = "Recomand Holter și ecografie Doppler; control cu Dr. Enescu.";
    const result = await redactionGate(
      { rawText: raw, practiceId: "p" },
      {
        // NER tags all three as PERSON — the gate must keep the eponyms
        // and redact only the actual person.
        findPersonSpansFn: async () => [
          { start: raw.indexOf("Holter"), end: raw.indexOf("Holter") + 6, kind: "person" },
          { start: raw.indexOf("Doppler"), end: raw.indexOf("Doppler") + 7, kind: "person" },
          { start: raw.indexOf("Enescu"), end: raw.indexOf("Enescu") + 6, kind: "person" },
        ],
        findResidualSpansFn: async () => [],
      },
    );
    expect(result.redactedText).toContain("Holter");
    expect(result.redactedText).toContain("Doppler");
    expect(result.redactedText).not.toContain("Enescu");
  });

  it("fails closed when the NER layer is down", async () => {
    await expect(
      redactionGate(
        { rawText: RAW, practiceId: "p" },
        {
          findPersonSpansFn: async () => {
            throw new Error("service unreachable");
          },
          findResidualSpansFn: haikuStub,
        },
      ),
    ).rejects.toThrow("service unreachable");
  });

  it("fails closed when the Haiku layer is down", async () => {
    await expect(
      redactionGate(
        { rawText: RAW, practiceId: "p" },
        {
          findPersonSpansFn: nerStub,
          findResidualSpansFn: async () => {
            throw new Error("model unavailable");
          },
        },
      ),
    ).rejects.toThrow("model unavailable");
  });
});

describe("the brand — unredacted tier2 text cannot pass", () => {
  it("gate output is branded and frozen", async () => {
    const result = await redactionGate(
      { rawText: "text fără PII", practiceId: "p" },
      {
        findPersonSpansFn: async () => [],
        findResidualSpansFn: async () => [],
      },
    );
    expect(isRedactedTranscript(result)).toBe(true);
    expect(Object.isFrozen(result)).toBe(true);
    expect(() => assertRedactedTranscript(result)).not.toThrow();
  });

  it("a forged look-alike object throws RedactionGateError", () => {
    const forged = {
      redactedText: "raw tier2 transcript full of PII",
      map: [],
    };
    expect(() => assertRedactedTranscript(forged)).toThrow(RedactionGateError);
    expect(isRedactedTranscript(forged)).toBe(false);
  });

  it("raw strings, null and undefined all throw", () => {
    for (const value of ["transcript brut", null, undefined, 42, {}]) {
      expect(() => assertRedactedTranscript(value)).toThrow(RedactionGateError);
    }
  });
});
