// Text → speakable Romanian, for TTS only. The screen keeps "09:40" and
// "0771 155 112"; the voice gets "nouă și patruzeci" and digit-by-digit
// groups. Applied at the TTS boundary (api/assistant/tts) so no prompt has to
// beg the model to write numbers twice — display form and spoken form are the
// same text, transformed here.
//
// Deliberately narrow: clock times, time ranges, phone numbers. Everything
// else (prices, dates in words, counts) already reads acceptably.

// 0..59 in Romanian, FEMININE where number gender applies (ora două,
// douăsprezece, douăzeci și două) — clock hours and minutes agree with the
// feminine "oră"/"minut(e)" reading TTS produces most naturally.
const UNITS = [
  "zero",
  "unu",
  "două",
  "trei",
  "patru",
  "cinci",
  "șase",
  "șapte",
  "opt",
  "nouă",
] as const;
const TEENS = [
  "zece",
  "unsprezece",
  "douăsprezece",
  "treisprezece",
  "paisprezece",
  "cincisprezece",
  "șaisprezece",
  "șaptesprezece",
  "optsprezece",
  "nouăsprezece",
] as const;
const TENS = ["", "", "douăzeci", "treizeci", "patruzeci", "cincizeci"] as const;

export function numberWordsRo(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 59) return String(n);
  if (n < 10) return UNITS[n];
  if (n < 20) return TEENS[n - 10];
  const tens = TENS[Math.floor(n / 10)];
  const unit = n % 10;
  return unit === 0 ? tens : `${tens} și ${UNITS[unit]}`;
}

// "09:40" → "nouă și patruzeci"; on the hour → "ora nouă" (the bare hour word
// alone is ambiguous with a count in running speech).
function timeWords(hh: string, mm: string): string {
  const h = Number(hh);
  const m = Number(mm);
  if (h > 23 || m > 59) return `${hh}:${mm}`; // not a clock time — leave it
  return m === 0 ? `ora ${numberWordsRo(h)}` : `${numberWordsRo(h)} și ${numberWordsRo(m)}`;
}

const DIGIT_WORDS = UNITS.map((w, i) => (i === 2 ? "doi" : w)); // digits read masculine: "doi"

// Digit-by-digit, comma-paused, grouped the way a Romanian receptionist
// dictates a number: national 07xx as 4-3-3 („zero șapte șapte unu, unu cinci
// cinci, unu unu doi"), +40 numbers as the country code then 3-3-3.
function phoneWords(raw: string): string {
  const plus = raw.trim().startsWith("+");
  let digits = raw.replace(/\D/g, "");

  let prefix = "";
  if (plus && digits.startsWith("40") && digits.length === 11) {
    prefix = "plus patru zero, ";
    digits = digits.slice(2);
  } else if (plus) {
    prefix = "plus ";
  }

  const sizes =
    digits.length === 10 && digits.startsWith("0") ? [4, 3, 3] : [];
  const groups: string[] = [];
  for (let i = 0; i < digits.length; ) {
    const size = sizes.shift() ?? 3;
    groups.push(
      digits
        .slice(i, i + size)
        .split("")
        .map((d) => DIGIT_WORDS[Number(d)])
        .join(" "),
    );
    i += size;
  }
  return prefix + groups.join(", ");
}

export function speakableRo(text: string): string {
  let out = text;

  // Phones FIRST, so their digit groups are never half-eaten by the time
  // rules. Phone-shaped = starts with + or 0 (Romanian numbers do) and holds
  // 9–13 digits over spaces/dots/dashes — years ("2026") and prices ("250")
  // are too short and start wrong, so they never match.
  out = out.replace(/(?:\+|(?<![\d,.])0)\d(?:[\d .-]*\d)?/g, (m) => {
    const digitCount = m.replace(/\D/g, "").length;
    return digitCount >= 9 && digitCount <= 13 ? phoneWords(m) : m;
  });

  // Ranges before single times: "09:00–17:00" → "de la ora nouă până la ora
  // șaptesprezece".
  out = out.replace(
    /\b(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})\b/g,
    (_m, h1, m1, h2, m2) =>
      `de la ${timeWords(h1, m1)} până la ${timeWords(h2, m2)}`,
  );

  // Single clock times.
  out = out.replace(/\b(\d{1,2}):(\d{2})\b/g, (_m, hh, mm) => timeWords(hh, mm));

  return out;
}
