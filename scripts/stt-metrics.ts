// Text metrics for the STT benchmark (TASK-029) — separated from the runner
// so they can be unit-tested (tests/unit/stt-metrics.test.ts).

export const stripDiacritics = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "");

export const tokenize = (s: string, foldDiacritics: boolean) => {
  const base = foldDiacritics ? stripDiacritics(s) : s;
  return base
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
};

/** Word error rate: Levenshtein distance over word tokens / reference length. */
export function wer(ref: string[], hyp: string[]): number {
  const rows = ref.length + 1;
  const cols = hyp.length + 1;
  let prev = Array.from({ length: cols }, (_, j) => j);
  for (let i = 1; i < rows; i++) {
    const cur = new Array<number>(cols);
    cur[0] = i;
    for (let j = 1; j < cols; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return ref.length === 0 ? 0 : prev[cols - 1] / ref.length;
}

/** Of the vocab terms that occur in the reference, how many appear in the hypothesis? */
export function termRecall(refText: string, hypText: string, vocab: string[]) {
  const norm = (s: string) => stripDiacritics(s).toLowerCase();
  // Whole-word match — a bare substring test would count "puls" as a hit
  // inside "pulsatil". \b is ASCII-only, so use Unicode-letter lookarounds.
  const containsTerm = (text: string, term: string) => {
    const escaped = norm(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(
      `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
      "u",
    ).test(text);
  };
  const nRef = norm(refText);
  const nHyp = norm(hypText);
  const inRef = vocab.filter((t) => containsTerm(nRef, t));
  const hit = inRef.filter((t) => containsTerm(nHyp, t));
  const missed = inRef.filter((t) => !containsTerm(nHyp, t));
  return { total: inRef.length, hit: hit.length, missed };
}
