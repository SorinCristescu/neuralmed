// Redaction spans → typed placeholders + reversible map (TASK-036, PRD §
// Security: "Redaction produces redacted_text + a reversible redaction_map
// stored only in tier2"). Pure text machinery — no I/O.

export type RedactionKind = "cnp" | "phone" | "person" | "other";

export type RedactionSpan = {
  start: number; // inclusive, UTF-16 offsets into the original text
  end: number; // exclusive
  kind: RedactionKind;
};

export type RedactionMapEntry = {
  placeholder: string;
  original: string;
  kind: RedactionKind;
};

const PLACEHOLDER_LABEL: Record<RedactionKind, string> = {
  cnp: "CNP",
  phone: "TELEFON",
  person: "NUME",
  other: "PII", // residual identifiers (addresses, emails) from the Haiku pass
};

/**
 * Convert Unicode CODE-POINT offsets (what Python/spaCy count) into UTF-16
 * code-unit offsets (what JS strings index). They diverge as soon as the
 * text contains an astral character (emoji, some symbols) — without this,
 * every span after the first emoji is shifted and PII tails would leak.
 */
export function codePointSpanToUtf16(
  text: string,
  span: { start: number; end: number },
): { start: number; end: number } | null {
  let cp = 0;
  let utf16 = 0;
  let start = -1;
  let end = -1;
  for (const ch of text) {
    if (cp === span.start) start = utf16;
    if (cp === span.end) end = utf16;
    cp += 1;
    utf16 += ch.length; // 1 for BMP, 2 for astral
  }
  if (cp === span.start) start = utf16;
  if (cp === span.end) end = utf16;
  if (start < 0 || end < 0 || end <= start) return null;
  return { start, end };
}

/**
 * Locate every verbatim occurrence of each item in `text`. Items containing
 * placeholder brackets or not occurring verbatim are discarded — a caller
 * (the Haiku pass) may only ADD redactions it can anchor exactly.
 */
export function locateAll(
  text: string,
  items: { text: string; kind: RedactionKind }[],
): RedactionSpan[] {
  const spans: RedactionSpan[] = [];
  for (const item of items) {
    if (item.text.length < 2) continue;
    if (item.text.includes("[") || item.text.includes("]")) continue;
    let from = 0;
    for (;;) {
      const at = text.indexOf(item.text, from);
      if (at === -1) break;
      spans.push({ start: at, end: at + item.text.length, kind: item.kind });
      from = at + item.text.length;
    }
  }
  return spans;
}

/**
 * Merge overlapping/adjacent spans. On overlap the union is taken; the kind
 * of the EARLIER-starting span wins (ties: longer span). Sorted output.
 */
export function mergeSpans(spans: RedactionSpan[]): RedactionSpan[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: RedactionSpan[] = [];
  for (const span of sorted) {
    const last = merged[merged.length - 1];
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

/**
 * Replace spans with numbered typed placeholders ([NUME_1], [CNP_1],
 * [TELEFON_2]…) and build the reversible map. Identical originals of the
 * same kind reuse one placeholder, so "Popescu … Popescu" reads as the same
 * [NUME_1] in the redacted text — that consistency is what lets extraction
 * keep referential coherence without seeing the name.
 */
export function applyRedactions(
  text: string,
  spans: RedactionSpan[],
): { redactedText: string; map: RedactionMapEntry[] } {
  const merged = mergeSpans(spans);
  const map: RedactionMapEntry[] = [];
  const byKindValue = new Map<string, string>(); // `${kind}:${original}` → placeholder
  const counters: Record<RedactionKind, number> = {
    cnp: 0,
    phone: 0,
    person: 0,
    other: 0,
  };

  let redactedText = "";
  let cursor = 0;
  for (const span of merged) {
    if (span.start < cursor || span.end > text.length) continue; // defensive
    const original = text.slice(span.start, span.end);
    const key = `${span.kind}:${original}`;
    let placeholder = byKindValue.get(key);
    if (!placeholder) {
      counters[span.kind] += 1;
      placeholder = `[${PLACEHOLDER_LABEL[span.kind]}_${counters[span.kind]}]`;
      byKindValue.set(key, placeholder);
      map.push({ placeholder, original, kind: span.kind });
    }
    redactedText += text.slice(cursor, span.start) + placeholder;
    cursor = span.end;
  }
  redactedText += text.slice(cursor);

  return { redactedText, map };
}
