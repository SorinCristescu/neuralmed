import type Anthropic from "@anthropic-ai/sdk";

// How a doctor's-assistant request is shaped for speed and cost (ticket #101).
// Pure, no DB.

/**
 * The conversation with a cache breakpoint on its last block: each step of a
 * turn re-sends everything before it, so the prefix up to here is read from
 * the cache on the next step instead of paid again. The messages are copied,
 * never changed in place.
 */
export function withCacheBreakpoint(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  if (messages.length === 0) return messages;
  const last = messages[messages.length - 1];
  const blocks: Anthropic.ContentBlockParam[] =
    typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...last.content];
  if (blocks.length === 0) return messages;
  const tail = blocks[blocks.length - 1];
  // Thinking blocks take no breakpoint; every block a request can end on does.
  if (tail.type === "thinking" || tail.type === "redacted_thinking") return messages;
  blocks[blocks.length - 1] = { ...tail, cache_control: { type: "ephemeral" } } as Anthropic.ContentBlockParam;
  return [...messages.slice(0, -1), { ...last, content: blocks }];
}

// The reads whose answer the model has to compose from clinical text — the
// stronger model writes those up. Lists, schedules and navigation stay on the
// fast one.
const SYNTHESIS_TOOLS = new Set([
  "getPatientSummary",
  "getPatientHistory",
  "getPatientDiagnoses",
  "getPatientFormAnswers",
]);

export const ESCALATE_AFTER_TOOLS = 3;

/**
 * The model tier for the next step of a turn, by the kind of question: a
 * clinical synthesis, or a turn that already needed three or more tools,
 * goes to the stronger model; everything else to the fast one.
 */
export function assistantTaskFor(toolsSoFar: string[]): "assistant" | "assistant_escalated" {
  if (toolsSoFar.length >= ESCALATE_AFTER_TOOLS) return "assistant_escalated";
  return toolsSoFar.some((t) => SYNTHESIS_TOOLS.has(t)) ? "assistant_escalated" : "assistant";
}
