import { TRIAGE_KEYWORDS_RO } from "@/features/reception/triage-keywords-ro";

// Deterministic urgency triage (TASK-050, FR-017). Runs BEFORE any LLM on
// every inbound reception message; a match redirects to 112 and freezes the
// conversation for the bot — the LLM cannot override, because it is never
// consulted. Pure string matching, no model, no network.

export type TriageResult =
  | { urgent: false }
  | { urgent: true; matched: string };

// One normalization pipeline for BOTH the message and the keywords:
// lowercase → NFD → strip combining marks (diacritics, incl. the Romanian
// cedilla-vs-comma ș/ş mess) → non-alphanumerics to spaces → collapse.
// The result is space-padded so a plain `includes` is a whole-word/phrase
// match ("avc" never fires inside "avocat") — no regex built from
// user-extensible keywords (that would be an injection/ReDoS seam).
export function normalizeForTriage(text: string): string {
  const collapsed = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return ` ${collapsed} `;
}

// extraKeywords: per-practice extensions (tier1.practices.settings
// .triageKeywords). removedSeeded: seeded defaults the practice explicitly
// disabled (settings.triageKeywordRemovals) — additions are free, but every
// removal went through the typed-confirmation warning in the settings UI
// (TASK-083, FR-017: removals reduce safety coverage). Removal matching is
// by normalized form, so a diacritics variant can't dodge the list.
export function triageMessage(
  body: string,
  extraKeywords: readonly string[] = [],
  removedSeeded: readonly string[] = [],
): TriageResult {
  const haystack = normalizeForTriage(body);
  const removed = new Set(removedSeeded.map(normalizeForTriage));
  const seeded = TRIAGE_KEYWORDS_RO.filter(
    (k) => !removed.has(normalizeForTriage(k)),
  );
  for (const keyword of [...seeded, ...extraKeywords]) {
    const needle = normalizeForTriage(keyword);
    if (needle !== "  " && haystack.includes(needle)) {
      return { urgent: true, matched: keyword };
    }
  }
  return { urgent: false };
}

// Shared settings-shape reader for the webhook + voice agent call sites:
// practices.settings → the two triage lists, defensively typed.
export function triageSettingsFrom(settings: unknown): {
  extraKeywords: string[];
  removedSeeded: string[];
} {
  const s = settings as
    | { triageKeywords?: unknown; triageKeywordRemovals?: unknown }
    | null;
  const strings = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((k): k is string => typeof k === "string")
      : [];
  return {
    extraKeywords: strings(s?.triageKeywords),
    removedSeeded: strings(s?.triageKeywordRemovals),
  };
}

// Templated 112 redirect (FR-017 / US-009) — fixed copy, never generated.
// Honest about what this channel is: it directs to emergency services and
// does not promise monitoring. (Staff alerting lands with TASK-053.)
// Kept free of &, < and > so it can be embedded in TwiML verbatim.
export const EMERGENCY_RESPONSE_RO =
  "Mesajul dumneavoastră poate indica o urgență medicală. " +
  "Sunați ACUM la 112 sau mergeți la cea mai apropiată unitate de primiri urgențe. " +
  "Acest asistent automat nu poate gestiona urgențe medicale.";
