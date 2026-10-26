import { describe, expect, it } from "vitest";

import {
  expandHistory,
  traceEntry,
  TRACE_RESULT_MAX,
  type HistoryEntry,
} from "@/features/assistant/turnMemory";

// Ticket #99 (spec #67, 3.4): the assistant remembers between turns what its
// tools found, through the history the client sends back — nothing is saved.
// A past assistant turn that carries its tool calls becomes, for the model,
// the same tool_use → tool_result → answer it was.

const KNOWN = new Set(["getPatientSummary", "getPatientLabs"]);

describe("traceEntry", () => {
  it("keeps the tool, its input and the result the model saw, capped", () => {
    const big = { kind: "summary", text: "x".repeat(TRACE_RESULT_MAX * 2) };
    const t = traceEntry("getPatientSummary", { name: "Ion Popa" }, big);
    expect(t.tool).toBe("getPatientSummary");
    expect(t.input).toEqual({ name: "Ion Popa" });
    expect(t.result.length).toBeLessThanOrEqual(TRACE_RESULT_MAX + 20);
    expect(t.result.endsWith("…(trunchiat)")).toBe(true);
  });
});

describe("expandHistory", () => {
  const history: HistoryEntry[] = [
    { role: "user", content: "Ce are Ion Popa?" },
    {
      role: "assistant",
      content: "Ion Popa, văzut săptămâna trecută.",
      trace: [traceEntry("getPatientSummary", { name: "Ion Popa" }, { kind: "summary", patientId: "p-1" })],
    },
    { role: "user", content: "Și ce analize are?" },
  ];

  it("turns a past turn's tools back into tool_use and tool_result blocks", () => {
    const messages = expandHistory(history, KNOWN);
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant", "user"]);
    const call = messages[1].content as { type: string; name: string; input: unknown; id: string }[];
    expect(call[0]).toMatchObject({ type: "tool_use", name: "getPatientSummary", input: { name: "Ion Popa" } });
    const result = messages[2].content as { type: string; tool_use_id: string; content: string }[];
    expect(result[0]).toMatchObject({ type: "tool_result", tool_use_id: call[0].id });
    expect(result[0].content).toContain("p-1");
    expect(messages[3].content).toBe("Ion Popa, văzut săptămâna trecută.");
    expect(messages[4].content).toBe("Și ce analize are?");
  });

  it("drops a tool the assistant does not have (the history comes from the client)", () => {
    const messages = expandHistory(
      [
        { role: "user", content: "Salut" },
        { role: "assistant", content: "Bună ziua.", trace: [traceEntry("deleteEverything", {}, { ok: true })] },
        { role: "user", content: "Mulțumesc" },
      ],
      KNOWN,
    );
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("keeps a plain history as it was", () => {
    const plain: HistoryEntry[] = [{ role: "user", content: "Ce program am azi?" }];
    expect(expandHistory(plain, KNOWN)).toEqual([{ role: "user", content: "Ce program am azi?" }]);
  });

  it("gives every replayed call its own id", () => {
    const messages = expandHistory(
      [
        { role: "user", content: "a" },
        {
          role: "assistant",
          content: "b",
          trace: [
            traceEntry("getPatientSummary", { name: "A" }, {}),
            traceEntry("getPatientLabs", { name: "A" }, {}),
          ],
        },
        { role: "user", content: "c" },
        { role: "assistant", content: "d", trace: [traceEntry("getPatientLabs", { name: "B" }, {})] },
        { role: "user", content: "e" },
      ],
      KNOWN,
    );
    const ids = messages.flatMap((m) =>
      Array.isArray(m.content) ? (m.content as { type: string; id?: string }[]).filter((b) => b.type === "tool_use").map((b) => b.id) : [],
    );
    expect(new Set(ids).size).toBe(3);
  });
});
