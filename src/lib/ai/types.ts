// AI task taxonomy + model routing (TASK-022, PRD § Stack Integration).
// Every Claude call declares WHAT it is doing (task → model tier) and WHERE
// its text came from (source → redaction-gate enforcement).

export const AI_TASKS = [
  "classify", // cheap routing/intent decisions
  "chat", // reception conversation turns
  "chat_escalated", // reception turn retried on Sonnet (FR-016 low-confidence path)
  "redact_pass", // PHI redaction pre-pass
  "extract", // transcript → form-schema extraction
  "form_draft", // uploaded document → FormSchema draft
  "summary", // confirmed note → plain-language patient summary (FR-024)
  "referral", // confirmed note → referral-letter prose draft (TASK-088)
] as const;
export type AiTask = (typeof AI_TASKS)[number];

// Haiku carries the high-volume/cheap tasks; Sonnet the structured-output
// heavy lifting. Overridable per-tier via env without code changes.
const HAIKU = process.env.AI_MODEL_HAIKU ?? "claude-haiku-4-5-20251001";
const SONNET = process.env.AI_MODEL_SONNET ?? "claude-sonnet-5";

export const MODEL_BY_TASK: Record<AiTask, string> = {
  classify: HAIKU,
  chat: HAIKU,
  chat_escalated: SONNET,
  redact_pass: HAIKU,
  extract: SONNET,
  form_draft: SONNET,
  summary: HAIKU,
  // Referral letters are physician-facing clinical prose — Sonnet quality.
  referral: SONNET,
};

// Provenance of the prompt text. tier2 content may ONLY reach an external
// LLM after the redaction gate (Phase 2) has produced a 'tier2_redacted'
// payload — the client throws on 'tier2_raw', unconditionally.
// 'patient_direct' (TASK-051, FR-016) is reception-conversation text: stored
// in tier2 (PHI-treated at rest) but AUTHORED BY THE PATIENT and knowingly
// addressed to the bot — the agent runner delivers the deterministic
// transparency greeting and sets state.transparencySent BEFORE any model
// turn, so no message reaches an LLM prior to disclosure. A different
// provenance than clinical records, which never bypass the gate.
// 'authorizedPhysicianContext' (TASK-101, Phase 9 amendment — decision doc:
// docs/decisions/assistant-phi-and-persona.md): un-redacted clinical data of
// the TREATING PHYSICIAN'S OWN patient, produced ONLY by
// assistantClinicalContext() (treating-physician assertion + per-read audit).
// The only sanctioned raw-tier2 provenance; 'tier2_raw' still throws for
// every other path.
export type AiSource =
  | "tier1"
  | "tier2_redacted"
  | "tier2_raw"
  | "patient_direct"
  | "authorizedPhysicianContext";

export type AiUsageRow = {
  practiceId: string;
  task: AiTask;
  model: string;
  inputTokens: number;
  outputTokens: number;
};
