import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";

import {
  buildClassifyMessages,
  CLASSIFY_SYSTEM,
  CLASSIFY_TOOL,
  readClassification,
} from "@/lib/ai/prompts/classification";

// TASK-062 (FR-023): the uncertainty-escalates rule made mechanical. Any
// output that isn't a clean stable/urgent tool call resolves to
// needs_attention — the classifier can never DEFAULT to stable.

const toolUse = (classification: unknown): Anthropic.Message["content"] => [
  {
    type: "tool_use",
    id: "t1",
    name: "classify_followup",
    input: { classification },
  } as unknown as Anthropic.ContentBlock,
];

describe("readClassification (uncertainty escalates)", () => {
  it("passes through a clean stable / urgent", () => {
    expect(readClassification(toolUse("stable"))).toBe("stable");
    expect(readClassification(toolUse("urgent"))).toBe("urgent");
  });

  it("explicit needs_attention stays needs_attention", () => {
    expect(readClassification(toolUse("needs_attention"))).toBe("needs_attention");
  });

  it("an off-enum value defaults to needs_attention, never stable", () => {
    expect(readClassification(toolUse("maybe"))).toBe("needs_attention");
    expect(readClassification(toolUse(undefined))).toBe("needs_attention");
    expect(readClassification(toolUse(null))).toBe("needs_attention");
  });

  it("no tool call at all → needs_attention", () => {
    const textOnly = [
      { type: "text", text: "Nu sunt sigur.", citations: [] },
    ] as unknown as Anthropic.Message["content"];
    expect(readClassification(textOnly)).toBe("needs_attention");
    expect(readClassification([])).toBe("needs_attention");
  });

  it("prompt + tool encode the 3-way triage and the escalation default", () => {
    expect(CLASSIFY_SYSTEM).toContain("needs_attention");
    expect(CLASSIFY_SYSTEM).toContain("NICIODATĂ \"stable\"");
    const props = CLASSIFY_TOOL.input_schema.properties as Record<string, unknown>;
    expect(props.classification).toMatchObject({
      enum: ["stable", "needs_attention", "urgent"],
    });
    const msgs = buildClassifyMessages("Cum vă simțiți?", "Mă doare capul");
    expect(msgs[0].content).toContain("Mă doare capul");
  });
});
