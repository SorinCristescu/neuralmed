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
  "lab_extract", // uploaded lab report (PDF/photo) → draft lab_results rows
  "assistant", // the doctor's assistant: schedules, lists, navigation (#101)
  "assistant_escalated", // the doctor's assistant writing up clinical text (#101)
] as const;
export type AiTask = (typeof AI_TASKS)[number];

// Haiku carries the high-volume/cheap tasks; Sonnet the structured-output
// heavy lifting. Overridable per-tier via env without code changes.
const HAIKU = process.env.AI_MODEL_HAIKU ?? "claude-haiku-4-5-20251001";
const SONNET = process.env.AI_MODEL_SONNET ?? "claude-sonnet-5";
// The doctor's assistant runs on its own pair, chosen with the eval set
// (#104, docs/agents/assistant-eval.md): Haiku 5.5 + Sonnet 5.5 passed 36/42
// where Haiku 4.5 + Sonnet 5 passed 29/42. The other tasks keep their models
// until an eval covers them.
const ASSISTANT = process.env.AI_MODEL_ASSISTANT ?? "claude-haiku-5-5";
const ASSISTANT_ESCALATED = process.env.AI_MODEL_ASSISTANT_ESCALATED ?? "claude-sonnet-5-5";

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
  // Reading printed values off a scan is vision + fidelity work — Sonnet.
  lab_extract: SONNET,
  // The doctor's assistant (#101): the fast model for lookups and lists, the
  // stronger one when it writes up clinical text (turnShape.ts).
  assistant: ASSISTANT,
  assistant_escalated: ASSISTANT_ESCALATED,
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
// the TREATING PHYSICIAN'S OWN patient. Two sanctioned producers, same legal
// basis (treating-physician assertion + per-read audit, DPIA-gated rollout):
//   1. assistantClinicalContext() — the doctor-facing assistant's tools;
//   2. lab-document extraction (0056/0057) — a scan the treating physician
//      themselves uploaded, read back under their audited context. An image
//      cannot pass the text redaction gate, which is exactly why it needs
//      this provenance rather than 'tier2_redacted'.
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
  /** Prompt caching (0135): tokens read from and written to the cache. */
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};
