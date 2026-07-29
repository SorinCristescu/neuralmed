import { describe, expect, it } from "vitest";

import {
  EXTRACT_LAB_RESULTS_TOOL,
  LAB_EXTRACTION_SYSTEM,
  readLabExtraction,
} from "../../src/lib/ai/prompts/lab-extraction";

// Lab-report extraction contract (0057): transcription-only rules in the
// prompt, and a parser that either yields a fully-validated extraction or
// null — no partially-trusted output reaches the insert path.

const toolUse = (input: unknown) => ({
  content: [{ type: "tool_use" as const, id: "t1", name: "report_lab_results", input }],
});

describe("lab extraction prompt", () => {
  it("encodes the transcription-only discipline", () => {
    expect(LAB_EXTRACTION_SYSTEM).toContain("Nu inventezi");
    expect(LAB_EXTRACTION_SYSTEM).toContain("NU interpretezi");
    expect(LAB_EXTRACTION_SYSTEM).toContain("se OMITE");
    // Patient identity never leaves the document via the extraction result.
    expect(LAB_EXTRACTION_SYSTEM).toContain("CNP");
    expect(EXTRACT_LAB_RESULTS_TOOL.name).toBe("report_lab_results");
  });
});

describe("readLabExtraction", () => {
  it("accepts a conforming extraction", () => {
    const out = readLabExtraction(
      toolUse({
        performedByLab: "Synevo",
        collectedAt: "2026-07-20",
        results: [
          { testName: "Hemoglobină", valueText: "13,2", unit: "g/dL", referenceRange: "12-16" },
          { testName: "TSH", valueText: "2.1" },
        ],
      }) as never,
    );
    expect(out?.results).toHaveLength(2);
    expect(out?.performedByLab).toBe("Synevo");
  });

  it("returns null on junk, a missing tool call, or a bad date", () => {
    expect(readLabExtraction({ content: [{ type: "text", text: "hi" }] } as never)).toBeNull();
    expect(readLabExtraction(toolUse({ results: "nu" }) as never)).toBeNull();
    expect(
      readLabExtraction(
        toolUse({ collectedAt: "20.07.2026", results: [] }) as never,
      ),
    ).toBeNull();
  });

  it("rejects an empty test name or value — no blank drafts", () => {
    expect(
      readLabExtraction(
        toolUse({ results: [{ testName: " ", valueText: "1" }] }) as never,
      ),
    ).toBeNull();
    expect(
      readLabExtraction(
        toolUse({ results: [{ testName: "TSH", valueText: "" }] }) as never,
      ),
    ).toBeNull();
  });

  it("caps a runaway result list at 80", () => {
    const results = Array.from({ length: 81 }, (_, i) => ({
      testName: `T${i}`,
      valueText: "1",
    }));
    expect(readLabExtraction(toolUse({ results }) as never)).toBeNull();
  });
});
