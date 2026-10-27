import type { FormField, FormSchema } from "@/features/forms/schema";

// `red_flag` detection — the PURE half (W7, spec §3.5 :433).
//
// ── WHY THIS FILE EXISTS, AND WHY IT DID NOT UNTIL NOW ─────────────────────
// `red_flag` was in SAFETY_TYPES from the beginning, offered in the builder
// with the hint "orice valoare pozitivă escaladează către medic" — while NO
// escalation code existed anywhere in the product. A physician authoring a
// form was told the platform would raise the answer to them; nothing did. The
// audit found it (W0-1) and W0 removed the PROMISE rather than shipping a
// half-escalation: the type still validated so stored schemas kept working,
// but it rendered as explicitly refused.
//
// This module and its server half are the promise, kept.
//
// ── HOW THE ROUTING WAS DECIDED (audit open input I-8) ─────────────────────
// The spec says "escalation routing" and points at the HITL matrix; it never
// says to whom, on what channel, or with what SLA. Rather than invent an
// answer, all three were DERIVED from the escalation this codebase already
// ran — `followup_urgent` / `followup_attention` (the WhatsApp follow-up
// classifier, removed with WhatsApp, ADR-0002), which is the same shape: a
// patient's form answer indicating deterioration must reach the treating
// physician.
//
//   to whom   → the TREATING physician, clinically scoped. tier2.tasks sets
//               physician_id, and the 0017 role policy then makes the task
//               invisible to colleagues ("physician tasks → physicians only,
//               and when physician_id is set, ONLY that physician").
//   channel   → the durable in-app task, which is NOT preference-gated, plus a
//               content-minimal Web Push for anyone who has not turned it off.
//               Exactly what createSystemTask already does.
//   SLA       → ⚠️ STILL UNDEFINED, and deliberately not invented here. An SLA
//               is a measurement-and-alerting policy (how long may this sit
//               before someone is chased), not a prerequisite for the
//               escalation existing. Nothing below promises a response time,
//               and no copy anywhere should, until a human sets one.
//
// ── THE ONE RULE THIS MODULE MUST KEEP ─────────────────────────────────────
// ⚠️ Detection is FAIL-LOUD, never fail-quiet. A value this module cannot
// interpret counts as flagged. The asymmetry is deliberate: a false escalation
// costs a physician ten seconds of reading; a missed one costs what the field
// was put there to catch. Every branch below resolves ambiguity towards
// flagging.

/** A field whose answer crossed its escalation condition. */
export type RedFlagHit = {
  fieldKey: string;
  /** The field's label, so the task is readable without loading the schema. */
  label: string;
  /**
   * The answer, as a short display string. ⚠️ This is PHI — the task detail
   * lives in tier2 and must never leave it (0017: "detail JSONB — context,
   * tier2, never leaves"). The Web Push carries the SOURCE only, no answer.
   */
  answer: string;
};

/**
 * Is this a positive answer to a red-flag field?
 *
 * The spec (§3.5) says "marked answers trigger escalation" without defining
 * "marked", so the rule is the one a form author would expect and the one that
 * errs towards escalating:
 *
 *   checkbox            → true is marked
 *   select / multiselect→ any selection except an explicit "none" sentinel
 *   scale / number      → any value above zero
 *   text / textarea     → any non-empty answer
 *   date                → any answer
 *   anything unhandled  → MARKED (fail loud)
 *
 * Only an explicitly empty answer — null, undefined, "", [], false, 0 — is
 * unmarked. There is no branch that treats an unrecognised shape as safe.
 */
export function isMarkedAnswer(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) && value > 0;
  if (typeof value === "string") {
    const t = value.trim();
    if (t === "") return false;
    // A scale/select answer arrives as a string; "0" is the unmarked end.
    if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t) > 0;
    return !NEGATIVE_SENTINELS.has(t.toLowerCase());
  }
  if (Array.isArray(value)) {
    // An empty multiselect is unmarked; a selection of ONLY the "none" option
    // is too — that is the author giving the patient a way to say "nothing".
    //
    // ⚠️ A NON-STRING ELEMENT COUNTS AS MARKED. The obvious way to write this
    // is `value.filter(v => typeof v === "string" && !NEGATIVE.has(v))`, and
    // it has a silent hole: an array of anything other than strings filters to
    // empty and reads as "nothing selected". That is precisely the fail-quiet
    // this module exists to prevent, so the predicate is inverted — an element
    // is unmarked only if it is a string AND a known sentinel.
    return value.some(
      (v) => typeof v !== "string" || !NEGATIVE_SENTINELS.has(v.toLowerCase()),
    );
  }
  // An object, a Map, something the form model does not produce today: it is
  // an answer of SOME kind on a red-flag field, and the safe reading is that
  // it is marked.
  return true;
}

// The option values a form author uses to mean "nothing to report". Kept
// small and explicit — a long fuzzy list would start swallowing real answers,
// which is the failure mode this whole module exists to avoid.
const NEGATIVE_SENTINELS = new Set([
  "nu",
  "niciunul",
  "niciuna",
  "none",
  "no",
  "fara",
  "fără",
  "absent",
  "absente",
  "negativ",
  "fara_risc_identificat",
]);

/**
 * Every red-flag field in this schema whose answer is marked.
 *
 * Pure: no database, no clock, no side effects — so the detection rule is
 * testable on its own, and the server half below has nothing to decide.
 */
export function detectRedFlags(
  schema: FormSchema,
  values: Record<string, unknown>,
): RedFlagHit[] {
  const hits: RedFlagHit[] = [];
  for (const field of schema.fields) {
    if (field.safetyType !== "red_flag") continue;
    const value = values[field.key];
    if (!isMarkedAnswer(value)) continue;
    hits.push({
      fieldKey: field.key,
      label: field.label,
      answer: displayAnswer(field, value),
    });
  }
  return hits;
}

/** An answer as a short display string (option labels, «Da»/«Nu»). */
export function displayAnswer(field: FormField, value: unknown): string {
  const labelFor = (v: string) =>
    field.options?.find((o) => o.value === v)?.label ?? v;
  if (typeof value === "boolean") return value ? "Da" : "Nu";
  if (Array.isArray(value)) {
    return value.map((v) => (typeof v === "string" ? labelFor(v) : String(v))).join(", ");
  }
  if (typeof value === "string") return labelFor(value);
  return String(value);
}
