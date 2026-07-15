import "server-only";

import { z } from "zod";

import type { FormField, FormSchema } from "@/features/forms/schema";
import { runClaude } from "@/lib/ai/client";
import { EXTRACTION_SYSTEM_PROMPT } from "@/lib/ai/prompts/extraction";
import {
  assertRedactedTranscript,
  type RedactedTranscript,
} from "@/lib/ai/redaction/gate";

import { buildExtractionTool, EXTRACTION_TOOL_NAME } from "./promptBuilder";

// Schema-driven extraction (TASK-038, FR-010): redacted transcript + form
// schema → note-draft fields. The input MUST be the redaction gate's
// branded output — assertRedactedTranscript throws on anything else, so
// raw tier2 text cannot reach this call path.
//
// The forced tool call makes output structurally valid; sanitizeEntry then
// enforces SEMANTICS the JSON Schema can't: never-invent (type mismatch →
// null), enum membership, no ICD codes in search terms, evidence must be a
// verbatim substring of the transcript (anti-hallucination).

// Point-in-time price/reimbursement snapshot embedded in a prescription line
// at confirm time (brief §3): a historical record stays reproducible even if
// versioning logic changes later. Resolved via resolveMedicineAt(cim, date).
export type MedicationSnapshot = {
  priceRetail: string | null;
  sublist: string | null;
  referencePrice: string | null;
  copayPercent: string | null;
  asOfDate: string; // visit date the values were resolved at
};

export type MedicationLine = {
  drug: string;
  dose: string | null;
  frequency: string | null;
  duration: string | null;
  // Set when the physician picks from the nomenclator (§6); absent for
  // AI-extracted free-text lines the physician confirms as-is.
  cimCode?: string | null;
  // Denormalised billing snapshot, populated at confirm time (§3).
  resolved?: MedicationSnapshot | null;
};

// Extraction only ever proposes SEARCH TERMS for icd10 fields (string[]);
// the review surface (TASK-041) replaces them with nomenclature selections —
// the only value shape the note confirm accepts for icd10 (FR-013).
export type Icd10Selection = { code: string; name: string };

export type ExtractedField = {
  value:
    | string
    | boolean
    | string[]
    | MedicationLine[]
    | Icd10Selection[]
    | null;
  confidence: number;
  evidence: string | null;
  // note_drafts contract; extraction always emits "pending" — the review
  // surface (TASK-040) moves entries through the other states.
  status: "pending" | "confirmed" | "edited" | "rejected";
};

export type ExtractionResult = Record<string, ExtractedField>;

const rawEntrySchema = z.object({
  value: z.unknown(),
  confidence: z.unknown(),
  evidence: z.unknown(),
});

// Shared with the review edit path (validateEditValue) so the number/date
// formats a physician may type never drift from what extraction sanitizes.
export const DECIMAL_PATTERN = /^-?\d+([.,]\d+)?$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Codes are forbidden in icd10 search terms (FR-013) — and models smuggle
// them INSIDE terms ("fibrilație atrială (I48)", "i48.1"), so codes are
// stripped token-wise, case-insensitively, not just exact-matched. Losing a
// rare legit letter+digits token (e.g. "B12") only weakens a search — safe.
const ICD_CODE_TOKEN = /(?<![\p{L}\p{N}])[A-Za-z]\d{2}([.,]\d+)?(?![\p{L}\p{N}])/gu;
// Evidence shorter than this can be found in any transcript by chance and
// would render as fake grounding in the review UI.
const MIN_EVIDENCE_LENGTH = 10;

const EMPTY: ExtractedField = {
  value: null,
  confidence: 0,
  evidence: null,
  status: "pending",
};

/** The contract degraded draft (PRD edge: extraction fails → all fields
 *  "not found", manual completion). Sections are layout, not data. */
export function emptyExtraction(schema: FormSchema): ExtractionResult {
  const result: ExtractionResult = {};
  for (const field of schema.fields) {
    if (field.type === "section") continue;
    result[field.key] = EMPTY;
  }
  return result;
}

function sanitizeValue(field: FormField, value: unknown): ExtractedField["value"] {
  if (value === null || value === undefined) return null;

  if (field.safetyType === "icd10") {
    if (!Array.isArray(value)) return null;
    const terms = value
      .filter((t): t is string => typeof t === "string")
      .map((t) =>
        t
          .replace(ICD_CODE_TOKEN, " ")
          .replace(/\(\s*\)/g, " ")
          .replace(/\s{2,}/g, " ")
          .trim(),
      )
      .filter((t) => t.length > 1);
    return terms.length > 0 ? terms : null;
  }
  if (field.safetyType === "medication") {
    if (!Array.isArray(value)) return null;
    const lines: MedicationLine[] = [];
    for (const line of value) {
      if (typeof line !== "object" || line === null) continue;
      const l = line as Record<string, unknown>;
      if (typeof l.drug !== "string" || l.drug.trim().length < 2) continue;
      const str = (v: unknown) =>
        typeof v === "string" && v.trim() ? v.trim() : null;
      lines.push({
        drug: l.drug.trim(),
        dose: str(l.dose),
        frequency: str(l.frequency),
        duration: str(l.duration),
      });
    }
    return lines.length > 0 ? lines : null;
  }

  switch (field.type) {
    case "checkbox":
      return typeof value === "boolean" ? value : null;
    case "number": {
      const text =
        typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
      return DECIMAL_PATTERN.test(text) ? text : null;
    }
    case "select":
    case "scale": {
      const allowed = new Set((field.options ?? []).map((o) => o.value));
      return typeof value === "string" && allowed.has(value) ? value : null;
    }
    case "multiselect": {
      if (!Array.isArray(value)) return null;
      const allowed = new Set((field.options ?? []).map((o) => o.value));
      const picked = value.filter(
        (v): v is string => typeof v === "string" && allowed.has(v),
      );
      return picked.length > 0 ? picked : null;
    }
    case "date": {
      return typeof value === "string" && ISO_DATE_PATTERN.test(value.trim())
        ? value.trim()
        : null;
    }
    default:
      return typeof value === "string" && value.trim() ? value.trim() : null;
  }
}

export function sanitizeEntry(
  field: FormField,
  raw: unknown,
  transcriptText: string,
): ExtractedField {
  const parsed = rawEntrySchema.safeParse(raw);
  if (!parsed.success) return EMPTY;

  const value = sanitizeValue(field, parsed.data.value);
  if (value === null) return EMPTY;

  const confidence =
    typeof parsed.data.confidence === "number"
      ? Math.min(1, Math.max(0, parsed.data.confidence))
      : 0;

  // Evidence must be a verbatim quote of meaningful length — a fabricated
  // or trivially-matching quote is worse than none (the review UI
  // highlights it in the transcript as grounding).
  const evidence =
    typeof parsed.data.evidence === "string" &&
    parsed.data.evidence.length >= MIN_EVIDENCE_LENGTH &&
    transcriptText.includes(parsed.data.evidence)
      ? parsed.data.evidence
      : null;

  return { value, confidence, evidence, status: "pending" };
}

type RunClaudeFn = typeof runClaude;

export async function extractNoteFields(
  params: {
    schema: FormSchema;
    transcript: RedactedTranscript;
    practiceId: string;
  },
  runClaudeFn: RunClaudeFn = runClaude,
): Promise<ExtractionResult> {
  const { schema, transcript, practiceId } = params;
  assertRedactedTranscript(transcript); // THE gate — raw tier2 text throws

  const tool = buildExtractionTool(schema);
  const response = await runClaudeFn({
    task: "extract",
    source: "tier2_redacted",
    practiceId,
    system: EXTRACTION_SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Transcrierea consultației (anonimizată):\n\n${transcript.redactedText}`,
      },
    ],
    tools: [tool],
    toolChoice: { type: "tool", name: EXTRACTION_TOOL_NAME },
    // Value + verbatim evidence per field — scale with schema size.
    maxTokens: Math.min(16384, 2048 + 400 * schema.fields.length),
  });

  if (response.stop_reason === "max_tokens") {
    throw new Error(
      "extract: output truncated at max_tokens — schema too large for the budget",
    );
  }
  const toolUse = response.content.find((b) => b.type === "tool_use");
  if (!toolUse || toolUse.type !== "tool_use") {
    throw new Error("extract: model returned no tool call");
  }
  const fields =
    typeof toolUse.input === "object" && toolUse.input !== null
      ? ((toolUse.input as Record<string, unknown>).fields as
          | Record<string, unknown>
          | undefined)
      : undefined;

  const result: ExtractionResult = {};
  for (const field of schema.fields) {
    if (field.type === "section") continue;
    result[field.key] = sanitizeEntry(
      field,
      fields?.[field.key],
      transcript.redactedText,
    );
  }
  return result;
}
