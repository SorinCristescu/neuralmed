// AI task taxonomy + model routing (TASK-022, PRD § Stack Integration).
// Every Claude call declares WHAT it is doing (task → model tier) and WHERE
// its text came from (source → redaction-gate enforcement).

export const AI_TASKS = [
  "classify", // cheap routing/intent decisions
  "chat", // reception conversation turns
  "redact_pass", // PHI redaction pre-pass
  "extract", // transcript → form-schema extraction
  "form_draft", // uploaded document → FormSchema draft
] as const;
export type AiTask = (typeof AI_TASKS)[number];

// Haiku carries the high-volume/cheap tasks; Sonnet the structured-output
// heavy lifting. Overridable per-tier via env without code changes.
const HAIKU = process.env.AI_MODEL_HAIKU ?? "claude-haiku-4-5-20251001";
const SONNET = process.env.AI_MODEL_SONNET ?? "claude-sonnet-5";

export const MODEL_BY_TASK: Record<AiTask, string> = {
  classify: HAIKU,
  chat: HAIKU,
  redact_pass: HAIKU,
  extract: SONNET,
  form_draft: SONNET,
};

// Provenance of the prompt text. tier2 content may ONLY reach an external
// LLM after the redaction gate (Phase 2) has produced a 'tier2_redacted'
// payload — the client throws on 'tier2_raw', unconditionally.
export type AiSource = "tier1" | "tier2_redacted" | "tier2_raw";

export type AiUsageRow = {
  practiceId: string;
  task: AiTask;
  model: string;
  inputTokens: number;
  outputTokens: number;
};
