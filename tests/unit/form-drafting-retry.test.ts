import { describe, expect, it } from "vitest";

import { retryTurns } from "@/lib/ai/prompts/form-drafting";

// The drafting retry (TASK-023): after an invalid schema, the model gets the
// validation errors and proposes again. The API refuses a plain user text
// right after a tool_use («tool_use ids were found without tool_result
// blocks immediately after»), so every retry failed with a 400. The errors
// go back as the tool_result of that tool_use.

describe("retryTurns", () => {
  const first = [
    { type: "text" as const, text: "Iată schema.", citations: null },
    { type: "tool_use" as const, id: "toolu_1", name: "propose_form_schema", input: { title: "x" }, caller: { type: "direct" as const } },
  ];

  it("answers the tool_use with a tool_result carrying the errors", () => {
    const turns = retryTurns(first as never, "- fields.5.unit: Unitatea…");
    expect(turns).toHaveLength(2);
    expect(turns[0]).toEqual({ role: "assistant", content: first });
    expect(turns[1].role).toBe("user");
    const content = turns[1].content as { type: string; tool_use_id?: string; is_error?: boolean; content?: string }[];
    expect(content[0]).toMatchObject({ type: "tool_result", tool_use_id: "toolu_1", is_error: true });
    expect(content[0].content).toContain("fields.5.unit");
  });

  it("without a tool_use, the errors go as plain text", () => {
    const turns = retryTurns([{ type: "text", text: "nimic", citations: null }] as never, "- x");
    expect(turns[1]).toMatchObject({ role: "user" });
    expect(typeof turns[1].content).toBe("string");
  });
});
