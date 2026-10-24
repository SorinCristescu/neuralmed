import "server-only";

// Reconfirmation (brief §4.2). Closes a real gap: before this, NOTHING in the
// codebase ever moved an appointment out of 'booked' except cancellation, so
// `confirmed` and `no_show` were statuses the schema allowed and no code ever
// wrote. Reports aggregating on them read zero forever.
//
// A reconfirmation is not a calendar WRITE in the Invariant #3 sense — it
// changes no time, doctor or patient, only records that the patient said they
// are coming — so it does not need the stage/commit gate. Cancelling or
// moving from a reminder reply still does.

const POSITIVE = [
  "da",
  "dda",
  "confirm",
  "confirmat",
  "sigur",
  "desigur",
  "ok",
  "okay",
  "vin",
  "voi veni",
  "particip",
  "ramane",
  "ramâne",
  // Live 2026-07-28: the patient answered the read-back with "Corect." and
  // fell through to the model. classifyReconfirmReply only runs while a
  // staged action is pending, so the plain-affirmation risk is bounded.
  "corect",
  "e corect",
  "este corect",
  "exact",
  "perfect",
  "asa este",
  "așa este",
];

const NEGATIVE = ["nu", "nu pot", "nu vin", "anulez", "anuleaza", "reprogramez"];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type ReconfirmIntent = "confirm" | "decline" | "unclear";

/**
 * Classify a reminder reply deterministically. Deliberately conservative:
 * anything that is not clearly yes/no is `unclear` and goes to the agent,
 * because silently marking a patient confirmed on an ambiguous reply is a
 * no-show waiting to happen.
 */
export function classifyReconfirmReply(text: string): ReconfirmIntent {
  const t = normalize(text);
  if (!t) return "unclear";
  // Check negatives FIRST: "nu vin" contains "vin".
  if (NEGATIVE.some((n) => t === n || t.startsWith(`${n} `))) return "decline";
  if (POSITIVE.some((p) => t === p || t.startsWith(`${p} `))) return "confirm";
  return "unclear";
}
