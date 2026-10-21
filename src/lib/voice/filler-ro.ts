// Holding phrases for the reception phone line.
//
// A tool-using turn takes a second or more: check_availability hits the database,
// commit_action writes an appointment, and the model runs either side of it.
// On WhatsApp that wait is invisible. On a CALL it is dead air, and dead air
// on a phone reads as a dropped line — callers say "alo?" over the agent, which
// triggers barge-in and cancels the reply that was about to arrive.
//
// So the relay says what it is doing while it does it. These lines are FIXED
// copy, never model-generated: they are spoken before the agent has decided
// anything, so they may only ever describe the action the caller just asked
// for, never its outcome. Nothing here may imply something has been done.
//
// The relay has no database and no session state, so the intent is read from
// the only two things it holds: what the caller just said, and what the agent
// said last turn. That is sufficient because the read-back sentences are
// server-built and predictable (staging.ts) — "Deci: …" for a booking, "Mut
// programarea …" for a reschedule, "Anulez programarea …" for a cancellation.

export const FILLER_CHECKING = "Un moment să verific calendarul.";
export const FILLER_BOOKING = "Un moment să vă fac programarea.";
export const FILLER_RESCHEDULE = "Un moment să vă fac reprogramarea.";
export const FILLER_CANCEL = "Un moment să vă anulez programarea.";

// Asked for a human. `handoff` writes a staff task — it does NOT transfer the
// call — so this may not say "vă fac legătura", which would promise a live
// transfer that never comes. It matches RECEPTION_HANDOFF_RO's callback wording.
export const FILLER_HANDOFF =
  "Un moment să notez cererea dumneavoastră pentru un coleg de la recepție.";

// Said when the turn outlasts the first holding line. Deliberately empty of
// content: by this point the agent may be doing anything, so it can only buy
// time, not describe work.
export const FILLER_WAIT = "Un moment, vă rog.";

// Nobody has spoken for a while. The relay has no way to tell "thinking" from
// "put the phone down", so it asks once, then closes the call politely rather
// than holding an open line.
export const SILENCE_PROMPT = "Mai sunteți acolo?";
export const SILENCE_GOODBYE =
  "Nu vă aud. Vă rog să sunați din nou. O zi bună!";

// Affirmations that mean "go ahead" — the same vocabulary the server's
// reconfirmation classifier accepts (features/reception/server/reconfirm.ts).
// Duplicated rather than imported because that module is server-only and the
// relay is a plain node process. Kept deliberately SHORTER than the server's
// list: a filler on an ambiguous answer is a wrong promise, and the server
// still has the final say on whether anything is committed.
const AFFIRMATIVE = [
  "da",
  "dda",
  "confirm",
  "confirmat",
  "sigur",
  "desigur",
  "ok",
  "okay",
  "corect",
  "exact",
  "perfect",
  "vin",
  "de acord",
];

// Words that mean the caller is asking about times, which always costs a
// check_availability round trip.
const SCHEDULING = [
  "programare",
  "programez",
  "programa",
  "consultatie",
  "consult",
  "liber",
  "libere",
  "disponibil",
  "ora",
  "orar",
  "cand",
  "maine",
  "poimaine",
  "saptamana",
  "luni",
  "marti",
  "miercuri",
  "joi",
  "vineri",
];

const RESCHEDULE = ["reprogram", "mut", "muta", "schimb", "aman", "decal"];

// Asking for a person. "operator" and "receptie" are what callers actually
// say; "om" alone is too common a word to key on.
const HUMAN = [
  "cu cineva",
  "o persoana",
  "cu un om",
  "operator",
  "receptie",
  "receptia",
  "coleg",
  "asistenta",
  "vorbesc cu",
  "sa vorbesc",
];
const CANCEL = ["anul", "renunt", "nu mai vin", "nu mai pot veni"];

/** Lowercase, strip diacritics and punctuation — matches triage.ts's shape. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isAffirmative(text: string): boolean {
  const t = normalize(text);
  if (!t) return false;
  // Whole word or sentence opener ("da, sigur"), never a substring: "dar" and
  // "nu, da-mi altă oră" must not read as consent.
  return AFFIRMATIVE.some((a) => t === a || t.startsWith(`${a} `));
}

function isNegative(text: string): boolean {
  const t = normalize(text);
  return t === "nu" || t.startsWith("nu ");
}

function mentions(text: string, words: string[]): boolean {
  const t = normalize(text);
  return words.some((w) => t.includes(w));
}

/**
 * The line to speak while the agent works, or null to stay silent.
 *
 * Silence is the right answer more often than not: a filler on every turn is
 * worse than none, because the caller starts talking over a machine that keeps
 * announcing itself. Only turns that genuinely wait get one.
 */
export function fillerForTurn(input: {
  transcript: string;
  /** The agent's previous reply on this call, if any. */
  lastReply: string | null;
}): string | null {
  const { transcript, lastReply } = input;
  if (!transcript.trim()) return null;

  // A pending read-back ends in "Confirmați?" — the caller is answering it.
  // Only an affirmative leads to a write; anything else re-stages or asks a
  // question, which is fast and needs no cover.
  if (lastReply?.trim().endsWith("Confirmați?") && isAffirmative(transcript)) {
    if (/^\s*Deci\b/i.test(lastReply)) return FILLER_BOOKING;
    if (/\bMut programarea\b/i.test(lastReply)) return FILLER_RESCHEDULE;
    if (/\bAnulez\b/i.test(lastReply)) return FILLER_CANCEL;
    return FILLER_CHECKING;
  }

  // An explicit "no" never precedes a write.
  if (isNegative(transcript)) return null;

  // Asking for a person comes before the scheduling words, because "vreau să
  // vorbesc cu cineva despre programare" is a handoff, not a lookup.
  if (mentions(transcript, HUMAN)) return FILLER_HANDOFF;

  // Naming the action before any read-back exists: the agent is about to look
  // the appointment up, so promise only the lookup.
  if (mentions(transcript, CANCEL) || mentions(transcript, RESCHEDULE)) {
    return FILLER_CHECKING;
  }
  if (mentions(transcript, SCHEDULING)) return FILLER_CHECKING;

  return null;
}

// «Un moment, vă rog» is for a turn that is really slow: still running this
// long after the caller stopped. It used to be checked the instant the turn
// started, so with no topical filler it was said on EVERY turn (live call,
// 2026-10-21: «a repetat întruna Un moment vă rog»).
export const STILL_WAITING_AFTER_MS = 2500;

/** True when `p` settles (either way) within `ms`. */
export function settlesWithin(p: Promise<unknown>, ms: number): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const done = () => {
      clearTimeout(timer);
      resolve(true);
    };
    p.then(done, done);
  });
}
