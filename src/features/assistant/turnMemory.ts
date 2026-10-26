import type Anthropic from "@anthropic-ai/sdk";

// What the assistant remembers between turns (ticket #99, spec #67). Nothing
// is saved: the panel keeps, beside each answer, the tools that answer used —
// name, input and the result the MODEL saw (already stripped of identity
// data, agent.ts toolResultForModel) — and sends them back with the history.
// The server replays them as the tool_use → tool_result pair they were, so
// "și ce analize are?" finds the patient of the previous turn.
//
// The history comes from the client, so every replayed tool is checked
// against the assistant's own tools and every piece is capped. Replaying a
// result reaches nothing new: a tool the model calls next still checks the
// doctor's access by id (tools.read.ts).

/** One tool call of a past turn, as the client keeps it. */
export type TurnTrace = {
  tool: string;
  input: Record<string, unknown>;
  /** The result the model saw, as JSON, capped at TRACE_RESULT_MAX. */
  result: string;
};

export type HistoryEntry = {
  role: "user" | "assistant";
  content: string;
  /** Assistant turns only: the tools that answer used. */
  trace?: TurnTrace[];
};

export const TRACE_RESULT_MAX = 1500;
export const TRACE_INPUT_MAX = 500;
export const TRACE_CALLS_MAX = 6;

const TRUNCATED = "…(trunchiat)";

/** A tool call to remember: its input and the model's view of the result, capped. */
export function traceEntry(tool: string, input: Record<string, unknown>, modelResult: unknown): TurnTrace {
  const json = JSON.stringify(modelResult) ?? "null";
  return {
    tool,
    input,
    result: json.length > TRACE_RESULT_MAX ? json.slice(0, TRACE_RESULT_MAX) + TRUNCATED : json,
  };
}

/**
 * The history as the model's messages: a past assistant turn with a trace
 * becomes assistant(tool_use…) → user(tool_result…) → assistant(answer).
 * Unknown tools and oversized pieces are dropped, not trusted.
 */
export function expandHistory(history: HistoryEntry[], knownTools: ReadonlySet<string>): Anthropic.MessageParam[] {
  const messages: Anthropic.MessageParam[] = [];
  let n = 0;
  for (const entry of history) {
    const calls =
      entry.role === "assistant"
        ? (entry.trace ?? [])
            .filter(
              (t) =>
                knownTools.has(t.tool) &&
                t.result.length <= TRACE_RESULT_MAX + TRUNCATED.length &&
                (JSON.stringify(t.input) ?? "").length <= TRACE_INPUT_MAX,
            )
            .slice(0, TRACE_CALLS_MAX)
        : [];
    if (calls.length > 0) {
      const ids = calls.map(() => `hist_${n++}`);
      messages.push({
        role: "assistant",
        content: calls.map((t, i) => ({ type: "tool_use" as const, id: ids[i], name: t.tool, input: t.input })),
      });
      messages.push({
        role: "user",
        content: calls.map((t, i) => ({ type: "tool_result" as const, tool_use_id: ids[i], content: t.result })),
      });
    }
    messages.push({ role: entry.role, content: entry.content });
  }
  return messages;
}
