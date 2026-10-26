import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { db1 } from "@/lib/db/tier1/client";
import { aiUsage } from "@/lib/db/tier1/schema";
import {
  MODEL_BY_TASK,
  type AiSource,
  type AiTask,
} from "@/lib/ai/types";

// THE Claude entry point (TASK-022, PRD § Stack Integration). Nothing else
// in the codebase imports @anthropic-ai/sdk: routing, retries, usage
// accounting and the redaction gate all live here so no call path can skip
// them.

const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 750;

export class RedactionGateError extends Error {
  constructor() {
    super(
      "tier2 content must pass the redaction gate before any external LLM call " +
        "(source: 'tier2_raw' is never allowed)",
    );
    this.name = "RedactionGateError";
  }
}

// Enforcement hook: callers DECLARE provenance; the gate is an explicit
// WHITELIST — anything not listed (notably 'tier2_raw', and any future
// source added without review) throws. 'authorizedPhysicianContext' is the
// Phase 9 amendment (TASK-101): un-redacted treating-physician-own-patient
// data produced ONLY by assistantClinicalContext() (treating-physician
// assertion + per-read audit; decision doc
// docs/decisions/assistant-phi-and-persona.md). Every other raw-tier2 path
// still throws — the TASK-022 enforcement is otherwise untouched.
const ACCEPTED_SOURCES: ReadonlySet<AiSource> = new Set([
  "tier1",
  "tier2_redacted",
  "patient_direct",
  "authorizedPhysicianContext",
]);

export function assertRedactionGate(source: AiSource): void {
  if (!ACCEPTED_SOURCES.has(source)) throw new RedactionGateError();
}

function isRetryable(err: unknown): boolean {
  if (err instanceof Anthropic.APIError) {
    // 429 (rate limit), 529 (overloaded), 5xx.
    return err.status === 429 || err.status === 529 || (err.status ?? 0) >= 500;
  }
  return err instanceof Anthropic.APIConnectionError;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type RunClaudeParams = {
  task: AiTask;
  source: AiSource;
  practiceId: string;
  /**
   * A plain prompt, or blocks — the way to mark a cache breakpoint
   * (`cache_control`) after the part that never changes (#101).
   */
  system?: string | Anthropic.TextBlockParam[];
  messages: Anthropic.MessageParam[];
  tools?: Anthropic.Tool[];
  toolChoice?: Anthropic.MessageCreateParams["tool_choice"];
  maxTokens?: number;
  /** Overrides the task's model (Configurare recepție picks the reception model). */
  model?: string;
  /**
   * Streams the answer (#102): each piece of text as the model writes it.
   * The call still resolves with the whole message, so callers that read the
   * result need no change.
   */
  onText?: (delta: string) => void;
};

// Injectable seams for unit tests; production uses the singletons.
type Deps = {
  anthropic?: Pick<Anthropic, "messages">;
  usageDb?: { insert: typeof db1.insert };
};

let defaultClient: Anthropic | null = null;
function getClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY must be set");
  }
  defaultClient ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return defaultClient;
}

export async function runClaude(
  params: RunClaudeParams,
  deps: Deps = {},
): Promise<Anthropic.Message> {
  assertRedactionGate(params.source);

  const anthropic = deps.anthropic ?? getClient();
  const usageDb = deps.usageDb ?? db1;
  const model = params.model ?? MODEL_BY_TASK[params.task];

  let lastError: unknown;
  // Once a streamed piece reached the caller, a retry would show the answer
  // twice: the error goes up instead.
  let streamed = false;
  const onText = params.onText;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const request = {
        model,
        max_tokens: params.maxTokens ?? 4096,
        system: params.system,
        messages: params.messages,
        tools: params.tools,
        tool_choice: params.toolChoice,
      };
      let response: Anthropic.Message;
      if (onText) {
        const stream = anthropic.messages.stream(request);
        stream.on("text", (delta) => {
          streamed = true;
          onText(delta);
        });
        response = await stream.finalMessage();
      } else {
        response = await anthropic.messages.create(request);
      }

      // Per-practice token accounting (tier1.ai_usage). Best-effort: an
      // accounting hiccup must not fail the caller's AI result.
      try {
        await usageDb.insert(aiUsage).values({
          practiceId: params.practiceId,
          task: params.task,
          model,
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
          // input_tokens counts only what was neither read from nor written
          // to the cache; these two complete the bill (0135).
          cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
        });
      } catch (usageErr) {
        console.error("ai_usage logging failed", usageErr);
      }

      return response;
    } catch (err) {
      lastError = err;
      if (streamed || !isRetryable(err) || attempt === MAX_ATTEMPTS) throw err;
      await sleep(BASE_DELAY_MS * 2 ** (attempt - 1));
    }
  }
  throw lastError; // unreachable, satisfies control flow
}
