import { afterEach, describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";

import {
  assertRedactionGate,
  RedactionGateError,
  runClaude,
} from "@/lib/ai/client";
import { AI_TASKS, MODEL_BY_TASK } from "@/lib/ai/types";

function fakeResponse(): Anthropic.Message {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "test",
    content: [{ type: "text", text: "ok", citations: null }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 25 },
  } as unknown as Anthropic.Message;
}

function makeDeps() {
  const created: unknown[] = [];
  const usageRows: unknown[] = [];
  const anthropic = {
    messages: {
      create: vi.fn(async (params: unknown) => {
        created.push(params);
        return fakeResponse();
      }),
    },
  } as never;
  const usageDb = {
    insert: () => ({
      values: async (row: unknown) => {
        usageRows.push(row);
        return [] as never;
      },
    }),
  } as never;
  return { anthropic, usageDb, created, usageRows };
}

const base = {
  source: "tier1" as const,
  practiceId: "11111111-1111-1111-1111-111111111111",
  messages: [{ role: "user" as const, content: "salut" }],
};

afterEach(() => vi.useRealTimers());

describe("model routing", () => {
  it("haiku carries classify/chat/redact_pass; sonnet carries extract/form_draft", () => {
    expect(MODEL_BY_TASK.classify).toBe(MODEL_BY_TASK.chat);
    expect(MODEL_BY_TASK.chat).toBe(MODEL_BY_TASK.redact_pass);
    expect(MODEL_BY_TASK.extract).toBe(MODEL_BY_TASK.form_draft);
    expect(MODEL_BY_TASK.classify).not.toBe(MODEL_BY_TASK.extract);
    expect(MODEL_BY_TASK.classify).toContain("haiku");
    expect(MODEL_BY_TASK.extract).toContain("sonnet");
  });

  it("passes the routed model to the API call", async () => {
    for (const task of AI_TASKS) {
      const deps = makeDeps();
      await runClaude({ ...base, task }, deps);
      expect(deps.created[0]).toMatchObject({ model: MODEL_BY_TASK[task] });
    }
  });
});

describe("redaction gate", () => {
  it("throws on tier2_raw before any API call", async () => {
    const deps = makeDeps();
    await expect(
      runClaude({ ...base, task: "extract", source: "tier2_raw" }, deps),
    ).rejects.toBeInstanceOf(RedactionGateError);
    expect(deps.created).toHaveLength(0);
  });

  it("allows tier1 and tier2_redacted", () => {
    expect(() => assertRedactionGate("tier1")).not.toThrow();
    expect(() => assertRedactionGate("tier2_redacted")).not.toThrow();
    expect(() => assertRedactionGate("tier2_raw")).toThrow(RedactionGateError);
  });
});

describe("usage accounting", () => {
  it("writes one tier1.ai_usage row per successful call", async () => {
    const deps = makeDeps();
    await runClaude({ ...base, task: "form_draft" }, deps);
    expect(deps.usageRows).toEqual([
      {
        practiceId: base.practiceId,
        task: "form_draft",
        model: MODEL_BY_TASK.form_draft,
        inputTokens: 100,
        outputTokens: 25,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    ]);
  });

  it("records the tokens read from and written to the prompt cache (0135)", async () => {
    const deps = makeDeps();
    (deps.anthropic as { messages: { create: unknown } }).messages.create = vi.fn(async () => ({
      ...fakeResponse(),
      usage: { input_tokens: 40, output_tokens: 25, cache_read_input_tokens: 3000, cache_creation_input_tokens: 500 },
    }));
    await runClaude({ ...base, task: "assistant" }, deps);
    expect(deps.usageRows[0]).toMatchObject({ task: "assistant", inputTokens: 40, cacheReadTokens: 3000, cacheWriteTokens: 500 });
  });
});

describe("retry with backoff", () => {
  it("retries retryable errors then succeeds", async () => {
    vi.useFakeTimers();
    const deps = makeDeps();
    let calls = 0;
    (deps.anthropic as { messages: { create: unknown } }).messages.create =
      vi.fn(async () => {
        calls++;
        if (calls < 3) {
          throw new Anthropic.APIError(529, undefined, "overloaded", undefined);
        }
        return fakeResponse();
      });

    const promise = runClaude({ ...base, task: "chat" }, deps);
    await vi.runAllTimersAsync();
    const response = await promise;
    expect(calls).toBe(3);
    expect(response.usage.output_tokens).toBe(25);
  });

  it("does not retry non-retryable errors", async () => {
    const deps = makeDeps();
    let calls = 0;
    (deps.anthropic as { messages: { create: unknown } }).messages.create =
      vi.fn(async () => {
        calls++;
        throw new Anthropic.APIError(400, undefined, "bad request", undefined);
      });

    await expect(runClaude({ ...base, task: "chat" }, deps)).rejects.toThrow(
      "bad request",
    );
    expect(calls).toBe(1);
  });
});

describe("streaming (#102)", () => {
  function streamingDeps(opts: { failAfterText?: boolean } = {}) {
    const deps = makeDeps();
    let calls = 0;
    (deps.anthropic as unknown as { messages: { stream: unknown } }).messages.stream = vi.fn(() => {
      calls++;
      const handlers: ((d: string) => void)[] = [];
      return {
        on(event: string, fn: (d: string) => void) {
          if (event === "text") handlers.push(fn);
          return this;
        },
        async finalMessage() {
          for (const h of handlers) {
            h("Bună ");
            h("ziua.");
          }
          if (opts.failAfterText) throw new Anthropic.APIError(529, undefined, "overloaded", undefined);
          return fakeResponse();
        },
      };
    });
    return { deps, calls: () => calls };
  }

  it("hands each piece of text to onText and still logs the usage", async () => {
    const { deps } = streamingDeps();
    const pieces: string[] = [];
    const response = await runClaude({ ...base, task: "assistant", onText: (d) => pieces.push(d) }, deps);
    expect(pieces).toEqual(["Bună ", "ziua."]);
    expect(response.usage.output_tokens).toBe(25);
    expect(deps.usageRows).toHaveLength(1);
  });

  it("does not retry once text reached the caller: it would show twice", async () => {
    const { deps, calls } = streamingDeps({ failAfterText: true });
    await expect(runClaude({ ...base, task: "assistant", onText: () => {} }, deps)).rejects.toThrow();
    expect(calls()).toBe(1);
  });
});
