import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";

import { assistantTaskFor, withCacheBreakpoint } from "@/features/assistant/turnShape";

// Ticket #101 (spec #67, 3.6): the doctor's assistant reads the unchanged
// part of every request from the prompt cache, and picks the model by the
// kind of question.

describe("withCacheBreakpoint", () => {
  it("marks the last block of the conversation, on a copy", () => {
    const messages: Anthropic.MessageParam[] = [
      { role: "user", content: "Ce program am azi?" },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "getSchedule", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "[]" }] },
    ];
    const out = withCacheBreakpoint(messages);
    const last = out[2].content as { cache_control?: unknown }[];
    expect(last[0].cache_control).toEqual({ type: "ephemeral" });
    // The original is untouched: the next step adds its own breakpoint.
    expect((messages[2].content as { cache_control?: unknown }[])[0].cache_control).toBeUndefined();
    expect(out.slice(0, 2)).toEqual(messages.slice(0, 2));
  });

  it("turns a plain last message into a marked text block", () => {
    const out = withCacheBreakpoint([{ role: "user", content: "Salut" }]);
    expect(out[0].content).toEqual([{ type: "text", text: "Salut", cache_control: { type: "ephemeral" } }]);
  });

  it("leaves an empty conversation as it is", () => {
    expect(withCacheBreakpoint([])).toEqual([]);
  });
});

describe("assistantTaskFor", () => {
  it("keeps lookups, lists and navigation on the fast model", () => {
    expect(assistantTaskFor([])).toBe("assistant");
    expect(assistantTaskFor(["getSchedule"])).toBe("assistant");
    expect(assistantTaskFor(["findPatientForNavigation", "openScreen"])).toBe("assistant");
  });

  it("writes clinical text on the stronger model", () => {
    expect(assistantTaskFor(["getPatientSummary"])).toBe("assistant_escalated");
    expect(assistantTaskFor(["getPatientDiagnoses"])).toBe("assistant_escalated");
  });

  it("moves a turn that needed three tools to the stronger model", () => {
    expect(assistantTaskFor(["getSchedule", "getPatientLabs", "getFreeSlots"])).toBe("assistant_escalated");
  });
});
