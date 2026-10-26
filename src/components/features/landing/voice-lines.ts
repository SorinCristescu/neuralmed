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
// whenever any RO text here changes.

// Per-section captions (ro shown to RO visitors + spoken; en shown to EN
// visitors). Keys are the clip ids, which are also the mp3 filenames — usually
// equal to the section DOM id, except "s-cta", which the closing "s-hire"
// section opts into via data-narr-clip.
export const NARRATOR = {
  "s-not": {
    ro: "Înainte să-ți spun ce nu fac. Nu pun diagnostice. Nu recomand tratamente. Nu iau nicio decizie clinică. Schițez nota din ce s-a spus în consultație — tu confirmi, tu decizi, tu semnezi. Ca până acum. Nimic nu intră în fișa pacientului fără apobarea ta explicita.",
    en: "First — what I don't do.",
  },
  "s-journey": {
    ro: "Mă ocup de fiecare interacțiune cu pacientul. Programare, reamintiri, chestionar înainte de vizită, sumar pe înțelesul pacientului după, follow-up, rechemarea pacienților cronici. Niciun pacient nu se pierde pe drum.",
    en: "No patient falls through.",
  },
  "s-always": {
    ro: "Răspund mereu. La orice oră. Partea de recepție a echipei mele nu pleacă niciodată acasă: programări la telefon, cu preluare automată când nimeni nu poate răspunde, confirmări și reamintiri pe email, trimise la timp. Recepția ta nu mai doarme.",
    en: "I always answer. Even at 3 a.m.",
  },
  "s-scribe": {
    ro: "Îți scriu documentația, ca să nu-ți mai termini notele acasă. Ascult consultația — cu consimțământ afișat — și schițez nota direct pe formularul tău. Ți-o dau la confirmat, câmp cu câmp, între pacienți. Eu schițez, tu decizi — nu fac niciodată alegerea medicală. Tu semnezi, întotdeauna.",
    en: "I draft. You sign.",
  },
  "s-paper": {
    ro: "Mă ocup de hârtii. Raportare CNAS/SIUI, facturare, bilete de trimitere — pregătite de mine, verificate și trimise cu confirmarea ta. Tot ce e în jurul actului medical. Actul medical rămâne doar al tău.",
    en: "Paperwork is my job.",
  },
  "s-ask": {
    ro: "Întreabă-mă orice. Vorbește cu mine cum îți e mai ușor, scris sau cu voce. Cine e pacientul de la 15:00?» «A confirmat doamna Popescu? Cine a depășit termenul de monitorizare? Răspund pe loc, la orice oră despre pacienții tăi, agenda ta, activitatea ta.",
    en: "Ask me anything.",
  },
  "s-act": {
    ro: "Spune-mi — și e ca și făcut. Execut, nu doar informez. Spune-mi să anulez o oră, sun pacientul, îl reprogramez în prima ta fereastră, îți actualizez calendarul.",
    en: "Say it — and it's done. After you confirm.",
  },
  "s-cost": {
    ro: "Toate astea la o fracțiune din cost. Tot ce ar face o recepție, o asistents și un coordonator — mereu treaz, fără concedii, fără fluctuație de personal — la o fracțiune din costul acelor angajări.",
    en: "The cost? A fraction.",
  },
  "s-refs": {
    ro: "Referințele mele. Disponibil, fără concedii, fără pauze. Economisite 5-10 minute la fiecare pacient, doar din documentație.",
    en: "My references.",
  },
  "s-pricing": {
    ro: "Salariul meu. Mai mic decât crezi. Nu cer mult. Și nu cer niciodată mărire.",
    en: "My salary. Smaller than you'd think.",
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
