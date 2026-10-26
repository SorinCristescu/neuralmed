// Text → speakable Romanian, for TTS only. The screen keeps "09:40" and
// "0771 155 112"; the voice gets "nouă și patruzeci" and digit-by-digit
// groups. Applied at the TTS boundary (api/assistant/tts) so no prompt has to
// beg the model to write numbers twice — display form and spoken form are the
// same text, transformed here.
//
// Deliberately narrow: clock times, time ranges, phone numbers, and the
// handful of abbreviations/symbols a Romanian TTS voice mangles. Everything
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

// Day-of-month numbers are MASCULINE ("doi august", "douăzeci și unu
// august"), unlike clock numbers — and the 1st is traditionally "întâi".
const UNITS_M = ["zero", "unu", "doi", "trei", "patru", "cinci", "șase", "șapte", "opt", "nouă"] as const;

export function dayWordsRo(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 31) return String(n);
  if (n === 1) return "întâi";
  if (n < 10) return UNITS_M[n];
  if (n === 12) return "doisprezece";
  if (n < 20) return TEENS[n - 10];
  const tens = TENS[Math.floor(n / 10)];
  const unit = n % 10;
  return unit === 0 ? tens : `${tens} și ${UNITS_M[unit]}`;
}

const MONTHS_RO = [
  "ianuarie", "februarie", "martie", "aprilie", "mai", "iunie",
  "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie",
] as const;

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

// Abbreviations and symbols a Romanian voice reads letter by letter or plain
// wrong. The assistant prompt already forbids them, but a prompt is a request
// and this is the boundary where it stops mattering whether the model complied:
// the doctor hears whatever arrives here. Screen text keeps the short forms.
const ABBREVIATIONS: [RegExp, string][] = [
  // "30 min" / "30min." → "30 de minute", with the numeral agreement Romanian
  // requires ("de" from 20 up). Minutes are the common case: durationMin comes
  // out of getVisitTypes on nearly every scheduling answer.
  [
    /\b(\d+)\s*min\.?(?=\s|$|[,.;:!?])/gi,
    "", // handled by the replacer below — placeholder keeps the table uniform
  ],
  [/\baprox\.\s*/gi, "aproximativ "],
  [/\bnr\.\s*/gi, "numărul "],
  [/\betc\./gi, "și așa mai departe"],
  [/\bde\s+ex\./gi, "de exemplu"],
  [/\bex\.\s*/gi, "de exemplu "],
  [/\bdr\.\s*/gi, "doctor "],
  [/\bstr\.\s*/gi, "strada "],
  [/\bb-?dul\.?\s+/gi, "bulevardul "],
  [/\bbd\.\s*/gi, "bulevardul "],
  [/\bet\.\s*/gi, "etajul "],
  [/\bap\.\s*/gi, "apartamentul "],
  [/\s*&\s*/g, " și "],
  [/\s*%/g, " la sută"],
  [/\bRON\b/g, "lei"],
];

/** Romanian numeral agreement: "de" from 20 up — EXCEPT when the number
 *  ends in 01–19 ("o sută nouăsprezece lei", but "o sută douăzeci de lei"). */
function withDe(n: number, noun: string): string {
  const rem = n % 100;
  const needsDe = n >= 20 && !(rem >= 1 && rem <= 19);
  return needsDe ? `${n} de ${noun}` : `${n} ${noun}`;
}

// "ion.popescu@gmail.com" dictated the Romanian way:
// „ion punct popescu a rond gmail punct com".
//
// "@" is „a rond" (from French "a rond"), the established form when Romanians
// read out an address. Not „la": that is the ordinary preposition, so mid
// sentence "ion la gmail" reads as running text instead of an address. Not
// "at": an English borrowing a Romanian voice pronounces badly.
function emailWords(email: string): string {
  return email
    .replace(/@/g, " a rond ")
    .replace(/\./g, " punct ")
    .replace(/-/g, " liniuță ")
    .replace(/_/g, " liniuță jos ")
    .replace(/\s+/g, " ")
    .trim();
}

// Markdown a TTS voice would read out loud as punctuation. The assistant
// prompt forbids all of this, but a prompt is a request and this is the
// boundary where compliance stops mattering: whatever arrives here is what
// the physician HEARS. Stripped, not rejected — the sentence is still good,
// only its decoration is noise.
function stripMarkdown(text: string): string {
  return (
    text
      // Fenced/inline code — keep the contents, drop the ticks.
      .replace(/```[a-z]*\n?/gi, "")
      .replace(/`([^`]+)`/g, "$1")
      // Bold/italic/strikethrough around a word.
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(?<![A-Za-zĂÂÎȘȚăâîșț0-9])[*_]([^*_\n]+)[*_](?![A-Za-zĂÂÎȘȚăâîșț0-9])/g, "$1")
      .replace(/~~(.+?)~~/g, "$1")
      // [text](url) → text: the URL is unreadable aloud and the label is the
      // part that carries meaning.
      .replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, "$1")
      // Headings and blockquotes at line start.
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s{0,3}>\s?/gm, "")
      // List markers at line start — "- Ion" is spoken "minus Ion", and
      // "1. Ion" becomes "unu punct Ion".
      .replace(/^\s{0,3}[-*+•]\s+/gm, "")
      .replace(/^\s{0,3}\d{1,2}[.)]\s+/gm, "")
      // Horizontal rules.
      .replace(/^\s{0,3}([-*_])\1{2,}\s*$/gm, "")
      // Table pipes: keep the cells, separate them by pauses.
      .replace(/^\s*\|(.+)\|\s*$/gm, (_m, row: string) =>
        row.split("|").map((c) => c.trim()).filter(Boolean).join(", "),
      )
      .replace(/^\s*\|?[\s:|-]{5,}\|?\s*$/gm, "")
  );
}

// ---------------------------------------------------------------------------
// Lab measurement units, spoken in full Romanian.
//
// WHY A TABLE AND NOT A PARSER: units are transcribed CHARACTER FOR CHARACTER
// off the patient's lab report by the extraction model (lab-extraction.ts
// rule 2), so the strings are whatever a Romanian laboratory happened to
// print — free text, not an enum. A table covers what those labs actually
// print and leaves anything unrecognized untouched, which reads as the raw
// letters: imperfect, but never wrong. A clever parser would confidently
// mispronounce the long tail instead.
//
// ORDER IS LOAD-BEARING: longest key first. "mg/dl" must be consumed before
// the bare "mg" rule can reach it, or the reader hears "miligrame slash dl".
//
// The micro prefix arrives as µ (U+00B5), μ (Greek mu, U+03BC), "u" or "mc"
// depending on the lab's font and the OCR — MU matches all four.
const MU = "(?:µ|μ|u|mc)";
const unit = (pattern: string, spoken: string): [RegExp, string] => [
  // No letter/digit either side: "mg" inside a word is not a unit, and the
  // trailing guard is what keeps "ml" from firing inside "mln". µ/μ are in
  // the leading guard too — without them "g/dl" matches INSIDE "µg/dl" and
  // strands the prefix as a spoken "µ".
  new RegExp(`(?<![A-Za-z0-9µμ])(?:${pattern})(?![A-Za-z0-9])`, "gi"),
  spoken,
];
// "/" with optional spaces, as labs print it ("mg/dl", "mg / dl").
const S = "\\s*\\/\\s*";

const MEDICAL_UNITS: [RegExp, string][] = [
  // ---- counts per volume, incl. scientific notation (hemogram) ----------
  unit(`(?:x\\s*)?10\\s*[\\^]?\\s*(?:3|³)${S}${MU}l`, "mii pe microlitru"),
  unit(`(?:x\\s*)?10\\s*[\\^]?\\s*(?:6|⁶)${S}${MU}l`, "milioane pe microlitru"),
  unit(`(?:x\\s*)?10\\s*[\\^]?\\s*(?:9|⁹)${S}l`, "miliarde pe litru"),
  unit(`(?:x\\s*)?10\\s*[\\^]?\\s*12${S}l`, "mii de miliarde pe litru"),
  unit(`(?:celule|cel)${S}${MU}l`, "celule pe microlitru"),
  unit(`mil${S}mm(?:3|³)`, "milioane pe milimetru cub"),
  unit(`${S}?mm(?:3|³)`, "pe milimetru cub"),
  unit(`${S}${MU}l`, "pe microlitru"),

  // ---- mass concentration ----------------------------------------------
  unit(`mg${S}dl`, "miligrame pe decilitru"),
  unit(`mg${S}l`, "miligrame pe litru"),
  unit(`mg${S}ml`, "miligrame pe mililitru"),
  unit(`${MU}g${S}dl`, "micrograme pe decilitru"),
  unit(`${MU}g${S}l`, "micrograme pe litru"),
  unit(`${MU}g${S}ml`, "micrograme pe mililitru"),
  unit(`g${S}dl`, "grame pe decilitru"),
  unit(`g${S}l`, "grame pe litru"),
  unit(`ng${S}dl`, "nanograme pe decilitru"),
  unit(`ng${S}ml`, "nanograme pe mililitru"),
  unit(`ng${S}l`, "nanograme pe litru"),
  unit(`pg${S}ml`, "picograme pe mililitru"),

  // ---- amount of substance ---------------------------------------------
  unit(`mmol${S}l`, "milimoli pe litru"),
  unit(`${MU}mol${S}l`, "micromoli pe litru"),
  unit(`nmol${S}l`, "nanomoli pe litru"),
  unit(`pmol${S}l`, "picomoli pe litru"),
  unit(`mol${S}l`, "moli pe litru"),
  unit(`mEq${S}l`, "miliechivalenți pe litru"),
  unit(`mOsm${S}kg`, "miliosmoli pe kilogram"),

  // ---- enzyme / hormone activity ---------------------------------------
  unit(`(?:mUI|mIU)${S}(?:l|ml)`, "miliunități internaționale pe litru"),
  unit(`(?:${MU}UI|${MU}IU)${S}ml`, "microunități internaționale pe mililitru"),
  unit(`(?:UI|IU)${S}l`, "unități internaționale pe litru"),
  unit(`(?:UI|IU)${S}ml`, "unități internaționale pe mililitru"),
  unit(`kU${S}l`, "kilounități pe litru"),
  unit(`U${S}l`, "unități pe litru"),
  unit(`U${S}ml`, "unități pe mililitru"),

  // ---- rates, pressure, body measures ----------------------------------
  // VSH is reported in mm/h on every Romanian hemogram.
  unit(`mm${S}h`, "milimetri pe oră"),
  unit(`ml${S}min${S}1[.,]73\\s*m(?:2|²)`,
    "mililitri pe minut pe un virgulă șaptezeci și trei metri pătrați"),
  unit(`ml${S}min`, "mililitri pe minut"),
  unit(`mg${S}24\\s*h`, "miligrame pe douăzeci și patru de ore"),
  unit(`mg${S}kg`, "miligrame pe kilogram"),
  unit(`kg${S}m(?:2|²)`, "kilograme pe metru pătrat"),
  unit("mmHg", "milimetri coloană de mercur"),
  // Blood-alcohol ICD-10 labels print this one, and it reaches the UI as a
  // diagnosis name.
  unit(`mg${S}100\\s*ml`, "miligrame pe o sută de mililitri"),
  unit("cmH2O", "centimetri coloană de apă"),
  unit("bpm", "bătăi pe minut"),

  // ---- bare units (LAST: every compound above owns its own slash) -------
  unit("fl", "femtolitri"),
  unit(`${MU}g`, "micrograme"),
  unit("ng", "nanograme"),
  unit("pg", "picograme"),
  unit("mg", "miligrame"),
  unit("ml", "mililitri"),
  unit("dl", "decilitri"),
  unit("kg", "kilograme"),
  unit("cm", "centimetri"),
  unit("mm", "milimetri"),
  unit("sec", "secunde"),
  // Vitals: the temperature field's unit (forms starters, 0062 temperature_c).
  [/\s*°\s*C\b/g, " grade Celsius"],
  // "pH" is said „pe-ha" in Romanian; spelled out it becomes „pe hache".
  [/\bpH\b/g, "pe ha"],
];

// Comparison and tolerance symbols. Romanian lab reports print results as
// "<0,5" or "12 ± 2" and the extraction copies them verbatim, so they reach
// the voice attached to a number. Only replaced NEXT TO a digit: a stray
// angle bracket in prose is likelier to be punctuation than a comparison.
const COMPARATORS: [RegExp, string][] = [
  [/<\s*(?=[\d.,])/g, "mai mic decât "],
  [/>\s*(?=[\d.,])/g, "mai mare decât "],
  [/≤\s*(?=[\d.,])/g, "mai mic sau egal cu "],
  [/≥\s*(?=[\d.,])/g, "mai mare sau egal cu "],
  [/(?<=[\d.,])\s*±\s*/g, " plus minus "],
];

export function speakableRo(text: string): string {
  let out = stripMarkdown(text);

  // Emails FIRST — once expanded ("punct", "la") nothing below can half-eat
  // their dots or digits.
  out = out.replace(
    /\b[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    (m) => emailWords(m),
  );

  // Units and comparators BEFORE the number rules: "12 mg/dl" must not have
  // its slash eaten by the range rule, and "<0,5" must not lose its bracket.
  for (const [pattern, replacement] of MEDICAL_UNITS)
    out = out.replace(pattern, replacement);
  for (const [pattern, replacement] of COMPARATORS)
    out = out.replace(pattern, replacement);

  // "L–V" (schedule shorthand) before the generic range rule sees the dash.
  out = out.replace(/\bL\s*[–—-]\s*V\b/g, "de luni până vineri");

  // Minutes first (its own replacer — it needs the number to pick "de").
  // The trailing dot is ambiguous: in "durează 30 min." it is the sentence's
  // full stop, in "30 min. și apoi" it belongs to the abbreviation. Dropping
  // it unconditionally deleted sentence ends and ran two sentences together
  // in the spoken output, so it is kept when what follows looks like a new
  // sentence (end of text, or a capital) and dropped otherwise.
  out = out.replace(/\b(\d+)\s*min\b(\.?)/gi, (m, n, dot, offset: number, full: string) => {
    const rest = full.slice(offset + m.length);
    const endsSentence = dot === "." && /^\s*([A-ZĂÂÎȘȚ]|$)/.test(rest);
    return withDe(Number(n), "minute") + (endsSentence ? "." : "");
  });
  for (const [pattern, replacement] of ABBREVIATIONS) {
    if (replacement === "") continue; // the minutes entry, already applied
    out = out.replace(pattern, replacement);
  }

  // Phones FIRST, so their digit groups are never half-eaten by the time
  // rules. Phone-shaped = starts with + or 0 (Romanian numbers do) and holds
  // 9–13 digits over spaces/dots/dashes — years ("2026") and prices ("250")
  // are too short and start wrong, so they never match.
  out = out.replace(/(?:\+|(?<![\d,.])0)\d(?:[\d .-]*\d)?/g, (m) => {
    const digitCount = m.replace(/\D/g, "").length;
    return digitCount >= 9 && digitCount <= 13 ? phoneWords(m) : m;
  });

  // Dates: "26.08.2026" and a digit day before a month name become words —
  // day numbers are masculine, the 1st is "întâi" (§11.3). Numeric d.m
  // WITHOUT a year is left alone: "2.5" is more often a decimal than a date.
  out = out.replace(
    /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g,
    (m, d, mo, y) => {
      const day = Number(d);
      const month = Number(mo);
      if (day < 1 || day > 31 || month < 1 || month > 12) return m;
      return `${dayWordsRo(day)} ${MONTHS_RO[month - 1]} ${y}`;
    },
  );
  out = out.replace(
    /\b(\d{1,2})\s+(ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\b/gi,
    (m, d, month) => {
      const day = Number(d);
      if (day < 1 || day > 31) return m;
      return `${dayWordsRo(day)} ${month}`;
    },
  );

  // Money: the "de" agreement on lei ("120 de lei", "119 lei"). RON has
  // already become "lei" via the abbreviation table.
  out = out.replace(/\b(\d{1,4})\s+lei\b/g, (_m, n) => withDe(Number(n), "lei"));

  // Ranges before single times: "09:00–17:00" → "de la ora nouă până la ora
  // șaptesprezece".
  out = out.replace(
    /\b(\d{1,2}):(\d{2})\s*[–—-]\s*(\d{1,2}):(\d{2})\b/g,
    (_m, h1, m1, h2, m2) =>
      `de la ${timeWords(h1, m1)} până la ${timeWords(h2, m2)}`,
  );

  // Single clock times. A time the text already introduces with "ora" ("la
  // ora 10:00") must not get a second one from timeWords — callers heard
  // "la ora ora zece".
  out = out.replace(/\b(ora\s+)?(\d{1,2}):(\d{2})\b/gi, (_m, ora: string | undefined, hh, mm) => {
    const words = timeWords(hh, mm);
    return ora ? `${ora}${words.replace(/^ora\s+/, "")}` : words;
  });

  // LAST: bare numeric ranges ("10-12" reads as "zece minus doisprezece").
  // It has to run after the clock rules — in "09:00–17:00" this pattern
  // happily matches the "00–17" in the middle and would leave a half-rewritten
  // string the time-range rule no longer recognises.
  out = out.replace(/\b(\d{1,2})\s*[–—-]\s*(\d{1,2})\b/g, "$1 până la $2");

  return out;
}

// ── The phone voice ─────────────────────────────────────────────────────────
// The Recepția AI speaks through ElevenLabs Flash v2.5, which does NOT turn
// digits into words (tts.ts). speakableRo handles "15:30", dates and phone
// numbers, but the model also writes hours as "15 și 30" or "sau 13", and the
// voice mumbled them (live demo call, 26 Oct 2026). So on the phone no digit
// may reach the voice: hours first, then every number left, as words.

const TENS_ALL = [
  "", "", "douăzeci", "treizeci", "patruzeci", "cincizeci",
  "șaizeci", "șaptezeci", "optzeci", "nouăzeci",
] as const;

function under100(n: number): string {
  if (n < 10) return UNITS[n];
  if (n < 20) return TEENS[n - 10];
  const tens = TENS_ALL[Math.floor(n / 10)];
  const unit = n % 10;
  return unit === 0 ? tens : `${tens} și ${UNITS[unit]}`;
}

function under1000(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const h =
    hundreds === 0 ? "" : hundreds === 1 ? "o sută" : `${under100(hundreds)} sute`;
  return [h, rest ? under100(rest) : ""].filter(Boolean).join(" ");
}

/**
 * A whole number 0..999 999 in Romanian words, feminine where agreement
 * applies ("două sute", "două mii", "douăzeci și una de mii") — the form
 * that reads right before most nouns a receptionist says (ore, locuri, mii).
 */
export function cardinalWordsRo(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999) return String(n);
  if (n === 0) return "zero";
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  let t = "";
  if (thousands === 1) t = "o mie";
  else if (thousands > 1) {
    let w = under1000(thousands);
    if (thousands % 10 === 1 && thousands % 100 !== 11) w = w.replace(/unu$/, "una");
    const r = thousands % 100;
    const de = thousands >= 20 && !(r >= 1 && r <= 19);
    t = `${w}${de ? " de" : ""} mii`;
  }
  return [t, rest ? under1000(rest) : ""].filter(Boolean).join(" ");
}

// A bare hour after a preposition or a list word ("la 9", "sau 13"), when
// what follows is not a noun it counts ("la 2 pacienți" stays a count).
const BARE_HOUR =
  /\b(la|sau|ori)\s+(\d{1,2})\b(?![:,.]\d)(?!\s+(?!și\b|sau\b|ori\b)[A-Za-zĂÂÎȘȚăâîșț])/g;

/** speakableRo for the phone voice: every number arrives as words. */
export function speakablePhoneRo(text: string): string {
  let out = speakableRo(text);
  // "15 și 30": an hour and its minutes, written the way they are said.
  out = out.replace(/\b(\d{1,2}) și (\d{2})\b/g, (m, hh: string, mm: string) => {
    const h = Number(hh);
    const min = Number(mm);
    return h <= 23 && min <= 59 ? `${numberWordsRo(h)} și ${numberWordsRo(min)}` : m;
  });
  out = out.replace(BARE_HOUR, (m, word: string, hh: string) => {
    const h = Number(hh);
    return h <= 23 ? `${word} ora ${numberWordsRo(h)}` : m;
  });
  // Decimals before whole numbers: "1,5" is „unu virgulă cinci".
  out = out.replace(/\b(\d+),(\d+)\b/g, (_m, a: string, b: string) => `${cardinalWordsRo(Number(a))} virgulă ${cardinalWordsRo(Number(b))}`);
  return out.replace(/\d+/g, (m) => cardinalWordsRo(Number(m)));
}
