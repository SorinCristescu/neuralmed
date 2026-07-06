import { isValidCnp } from "@/lib/cnp";

import type { RedactionSpan } from "./spans";

// Redaction gate layer 1/3 — deterministic patterns (TASK-036, PRD §
// Security: regex → spaCy NER → Haiku). Catches Romanian CNPs (checksum-
// validated: a random 13-digit lab value should not be redacted, a real
// CNP always is) and RO phone numbers as they arrive from STT — digit runs
// broken by spaces, dots, dashes or parentheses, often GLUED to unrelated
// numbers ("…030019 45 de ani"). Matching therefore slides a window over
// the digits of each run instead of trusting run boundaries; over-matching
// is safe (Haiku reviews residuals), under-matching is not.

// A digit run possibly split by separators; parentheses included so
// "(0722) 123 456" is one run.
const SEPARATED_DIGITS = /\d(?:[ .\-()]*\d)+|\d/g;

type DigitRun = {
  digits: string;
  /** positions[i] = index in the original text of the i-th digit */
  positions: number[];
};

function digitRuns(text: string): DigitRun[] {
  const runs: DigitRun[] = [];
  for (const match of text.matchAll(SEPARATED_DIGITS)) {
    const positions: number[] = [];
    let digits = "";
    for (let i = 0; i < match[0].length; i++) {
      const ch = match[0][i];
      if (ch >= "0" && ch <= "9") {
        digits += ch;
        positions.push((match.index ?? 0) + i);
      }
    }
    runs.push({ digits, positions });
  }
  return runs;
}

const windowSpan = (run: DigitRun, start: number, len: number): RedactionSpan => ({
  start: run.positions[start],
  end: run.positions[start + len - 1] + 1,
  kind: "cnp",
});

/** Any 13-digit window whose checksum validates — CNPs, wherever they sit. */
export function findCnpSpans(text: string): RedactionSpan[] {
  const spans: RedactionSpan[] = [];
  for (const run of digitRuns(text)) {
    for (let i = 0; i + 13 <= run.digits.length; i++) {
      if (isValidCnp(run.digits.slice(i, i + 13))) {
        spans.push({ ...windowSpan(run, i, 13), kind: "cnp" });
        i += 12; // continue after this CNP; overlaps merge later anyway
      }
    }
  }
  return spans;
}

// RO phone shapes: mobile/landline 0[237]xxxxxxxx (10 digits), or the same
// with country code 40 (11 digits, usually prefixed +/00 — the digits alone
// are matched; a leading "+" is absorbed into the span for cleanliness).
const NATIONAL_START = /^0[237]/;
const INTL_START = /^40[237]/;

/** RO phone numbers anywhere inside digit runs. */
export function findPhoneSpans(text: string): RedactionSpan[] {
  const spans: RedactionSpan[] = [];
  for (const run of digitRuns(text)) {
    let i = 0;
    while (i < run.digits.length) {
      let len = 0;
      let startIdx = i;
      if (
        INTL_START.test(run.digits.slice(i, i + 3)) &&
        i + 11 <= run.digits.length
      ) {
        len = 11;
        // Absorb a "00" dial prefix ("0040…") into the span.
        if (i >= 2 && run.digits.slice(i - 2, i) === "00") startIdx = i - 2;
      } else if (
        NATIONAL_START.test(run.digits.slice(i, i + 2)) &&
        i + 10 <= run.digits.length
      ) {
        len = 10;
      }
      if (len > 0) {
        const span: RedactionSpan = {
          start: run.positions[startIdx],
          end: run.positions[i + len - 1] + 1,
          kind: "phone",
        };
        // Absorb an immediately preceding "+" ("+40…").
        if (span.start > 0 && text[span.start - 1] === "+") span.start -= 1;
        spans.push(span);
        i += len;
      } else {
        i += 1;
      }
    }
  }
  return spans;
}

/** Layer-1 sweep: every deterministic PII pattern in one pass. */
export function findRegexSpans(text: string): RedactionSpan[] {
  return [...findCnpSpans(text), ...findPhoneSpans(text)];
}
