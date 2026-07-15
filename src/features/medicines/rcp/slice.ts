// Deterministic §4.5 slicing (brief §9.3) — text between heading "4.5" and
// heading "4.6". The RCP is a regulated document with FIXED section numbering
// (the RCP guideline mandates the structure), so extraction is mechanical.
//
// HARD RULES (§2.11, §9.3):
//   - NO LLM anywhere in this path. This module imports nothing that calls a
//     model — asserted by a test. It is pure string slicing.
//   - If the slice fails or looks anomalous (empty, no 4.6 boundary, absurd
//     length) → slice_ok = false; the caller stores full_text and the UI
//     shows ONLY the official PDF link. Never guess boundaries, never fuzzy.

// A section heading anchored to a line start: "4.5" or "4.5." followed by
// whitespace (the section title). Anchoring to a line start avoids matching
// an inline "4.5 mg" or a cross-reference like "vezi pct. 4.5".
const HEADING = (n: string) =>
  new RegExp(String.raw`(?:^|\n)[ \t]*${n.replace(".", "\\.")}\.?[ \t]+\S`, "g");

// A §4.5 longer than this is almost certainly a failed boundary match (the
// slice ran into the rest of the document) — treat as a slice failure.
const MAX_SECTION_CHARS = 40_000;

export type SliceResult =
  | { sliceOk: true; section: string }
  | { sliceOk: false; reason: string };

function firstHeadingIndex(text: string, n: string, from = 0): number {
  const re = HEADING(n);
  re.lastIndex = from;
  const m = re.exec(text);
  if (!m) return -1;
  // Point at the section number itself (skip the leading newline/space the
  // anchor consumed) so the slice starts at the heading, not before it.
  const lead = m[0].match(/^\s*/)?.[0].length ?? 0;
  return m.index + lead;
}

export function sliceSection45(fullText: string): SliceResult {
  if (!fullText || fullText.trim() === "") {
    return { sliceOk: false, reason: "text gol" };
  }
  const start = firstHeadingIndex(fullText, "4.5");
  if (start === -1) return { sliceOk: false, reason: "titlul 4.5 negăsit" };

  const end = firstHeadingIndex(fullText, "4.6", start + 1);
  if (end === -1) return { sliceOk: false, reason: "limita 4.6 negăsită" };
  if (end <= start) return { sliceOk: false, reason: "4.6 înaintea lui 4.5" };

  const section = fullText.slice(start, end).trim();
  if (section === "") return { sliceOk: false, reason: "secțiune goală" };
  if (section.length > MAX_SECTION_CHARS) {
    return { sliceOk: false, reason: "secțiune anormal de lungă" };
  }
  return { sliceOk: true, section };
}
