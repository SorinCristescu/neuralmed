import "server-only";

import { RedactionGateError } from "@/lib/ai/client";
import { findResidualSpans } from "./haiku-pass";
import { findRegexSpans } from "./regex";
import { findPersonSpans } from "./spacy-client";
import {
  applyRedactions,
  locateAll,
  type RedactionMapEntry,
  type RedactionSpan,
} from "./spans";

// THE redaction gate (TASK-037, FR-011): the ONLY path by which tier2 text
// may reach ai/client.ts. Three layers — regex (deterministic) → spaCy NER
// (persons) → Haiku (residual ambiguity) — every one FAIL CLOSED: if a
// layer cannot run, no redacted payload exists and no downstream LLM call
// can happen.
//
// The result is BRANDED with a module-private symbol: downstream consumers
// (extraction, TASK-038) call assertRedactedTranscript() and there is no
// way to mint the brand outside this module — a caller holding raw tier2
// text cannot forge its way past the check.

const REDACTED_BRAND = Symbol("neuralmed.redacted-transcript");

export type RedactedTranscript = {
  readonly redactedText: string;
  readonly map: RedactionMapEntry[];
  readonly [REDACTED_BRAND]: true;
};

export function isRedactedTranscript(
  value: unknown,
): value is RedactedTranscript {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<symbol, unknown>)[REDACTED_BRAND] === true
  );
}

/** Downstream enforcement: throw unless the payload came from this gate. */
export function assertRedactedTranscript(
  value: unknown,
): asserts value is RedactedTranscript {
  if (!isRedactedTranscript(value)) throw new RedactionGateError();
}

// Eponymous clinical terms that NER models tag as PERSON ("Recomand
// Holter" → Norman Holter). Redacting them destroys clinical meaning, and
// they are not patient identifiers. Dropped ONLY when a span is EXACTLY the
// eponym — a real patient named e.g. "Holter Ion" produces a longer span
// and stays redacted.
const CLINICAL_EPONYMS = new Set(
  [
    "holter",
    "doppler",
    "valsalva",
    "babinski",
    "parkinson",
    "alzheimer",
    "basedow",
    "graves",
    "hashimoto",
    "raynaud",
    "crohn",
    "hodgkin",
    "barrett",
    "mobitz",
    "wenckebach",
    "brugada",
    "marfan",
    "fallot",
    "ebstein",
    "wolff-parkinson-white",
    "adams-stokes",
    "korotkoff",
    "trendelenburg",
    "glasgow",
    "apgar",
  ].map((s) => s.normalize("NFD").replace(/\p{M}/gu, "")),
);

function dropClinicalEponyms(
  text: string,
  spans: RedactionSpan[],
): RedactionSpan[] {
  return spans.filter((span) => {
    if (span.kind !== "person") return true;
    const value = text
      .slice(span.start, span.end)
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .trim();
    return !CLINICAL_EPONYMS.has(value);
  });
}

// Injectable seams so gate COMPOSITION is unit-testable without network;
// production always uses the real three layers.
type GateDeps = {
  findPersonSpansFn?: typeof findPersonSpans;
  findResidualSpansFn?: typeof findResidualSpans;
};

export async function redactionGate(
  params: { rawText: string; practiceId: string },
  deps: GateDeps = {},
): Promise<RedactedTranscript> {
  const { rawText, practiceId } = params;
  const personSpans = deps.findPersonSpansFn ?? findPersonSpans;
  const residualSpans = deps.findResidualSpansFn ?? findResidualSpans;

  // Layers 1+2 on the raw text.
  const deterministic: RedactionSpan[] = dropClinicalEponyms(rawText, [
    ...findRegexSpans(rawText),
    ...(await personSpans(rawText)), // throws (fail closed) if NER is down
  ]);
  const partial = applyRedactions(rawText, deterministic);

  // Layer 3 reviews the PARTIALLY redacted text; residual substrings are
  // located back in the RAW text (they were never replaced, so they occur
  // verbatim there too) so one final application produces a single
  // consistent numbering and one reversible map.
  const residualOnPartial = await residualSpans(
    partial.redactedText,
    practiceId,
  );
  const residualItems = residualOnPartial.map((s) => ({
    text: partial.redactedText.slice(s.start, s.end),
    kind: s.kind,
  }));
  const residualOnRaw = locateAll(rawText, residualItems);

  const finalPass = applyRedactions(
    rawText,
    dropClinicalEponyms(rawText, [...deterministic, ...residualOnRaw]),
  );

  return Object.freeze({
    redactedText: finalPass.redactedText,
    map: finalPass.map,
    [REDACTED_BRAND]: true as const,
  });
}
