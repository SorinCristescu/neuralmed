// Single source of truth for Ava's spoken landing lines.
//
// - NARRATOR: the per-section caption text. motion.ts shows it in the dock
//   caption AND (when sound is on) plays the matching pre-generated mp3, whose
//   file is named by the section id. Keeping caption + spoken script here means
//   the two can never drift.
// - GREETING: the hero intro, spoken only (no caption) on the first "sound on".
// - CLIP_SCRIPT / CLIP_IDS: every pre-generated clip (greeting + one per
//   narrated section). scripts/generate-voice.ts writes
//   public/assets/audio/<id>.mp3 for each.
// - sanitizeName / nameSentence: the ONE dynamic line — the visitor's typed
//   name in the closing section — synthesized live by /api/tts.
//
// Pure module: no browser or server-only APIs, so the client player, the API
// route, and the build script can all import it. Re-run `npm run gen:voice`
// whenever any RO text here changes. The player skips a clip whose mp3 is
// missing (audio.ts), so delete a stale mp3 rather than keep a recording that
// no longer matches its caption.

// Per-section captions (ro shown to RO visitors + spoken; en shown to EN
// visitors). Keys are the clip ids, which are also the mp3 filenames — usually
// equal to the section DOM id, except "s-cta", which the closing "s-hire"
// section opts into via data-narr-clip.
export const NARRATOR = {
  "s-not": {
    ro: "Înainte să-ți spun ce fac — ce nu fac. Nu pun diagnostice. Nu recomand tratamente. Nu iau nicio decizie clinică. Nu sun și nu scriu pacienților singură. Orice schimbare pe care ți-o propun se face doar după ce apeși Confirmă.",
    en: "First — what I don't do.",
  },
  "s-ask": {
    ro: "Întreabă-mă orice despre pacienții și agenda ta, scris sau cu voce. Cine e pacientul de la 15:00? A confirmat doamna Popescu? Ce alergii are acest pacient? Răspunsul apare pe măsură ce îl scriu.",
    en: "Ask me anything.",
  },
  "s-act": {
    ro: "Îți propun, tu confirmi. Spune-mi să muți o programare: îți găsesc prima oră liberă și îți arăt propunerea. Apeși Confirmă și calendarul se actualizează. Apeși Renunță și nu se schimbă nimic.",
    en: "I propose. You confirm.",
  },
  "s-refs": {
    ro: "Știu doar ce trebuie. Datele de contact și de identitate ale pacientului nu ajung la modelul AI. Văd doar pacienții tăi. Răspunsurile clinice apar pe ecran.",
    en: "I only know what I need to.",
  },
  "s-cta": {
    ro: "Mulțumesc că m-ai ascultat. Dă-mi postul și promit că nu te dezamăgesc: pleci acasă la o oră normală, iar pacienții tăi se simt mai îngrijiți ca oricând.",
    en: "Thank you for hearing me out. Give me the job and I promise you won't be disappointed: you leave at a normal hour, and your patients feel more cared for than ever.",
  },
} as const;

export type NarratedSectionId = keyof typeof NARRATOR;

// Spoken-only hero intro (no on-screen caption).
export const GREETING = {
  id: "greeting",
  ro: "Bună — eu sunt Ava. Candidez la postul de asistent al cabinetului tău. Vrei să vezi ce știu să fac? Derulează — mă prezint pe scurt.",
} as const;

// Clip id → RO text the pre-gen script synthesizes. Greeting first, then the
// narrated sections in declaration order.
export const CLIP_SCRIPT: Record<string, string> = {
  [GREETING.id]: GREETING.ro,
  ...Object.fromEntries(
    Object.entries(NARRATOR).map(([id, { ro }]) => [id, ro]),
  ),
};

export const CLIP_IDS: string[] = Object.keys(CLIP_SCRIPT);

// Where a pre-generated clip is served from.
export const clipUrl = (id: string): string => `/assets/audio/${id}.mp3`;

// ── Typed-name closing line (server-side, /api/tts) ──────────────────────────

const NAME_MAX = 24;
// Keep letters (incl. RO diacritics), spaces, hyphens, apostrophes; drop the
// rest. \p{L} needs the /u flag.
const NAME_DISALLOWED = /[^\p{L}\s'-]/gu;

export function sanitizeName(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(NAME_DISALLOWED, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX);
}

export function nameSentence(name: string): string {
  return `Ne-am înțeles. De azi, îmi spui ${name}.`;
}
