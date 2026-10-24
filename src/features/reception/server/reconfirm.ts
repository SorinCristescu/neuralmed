import "server-only";

// The yes/no reading of a patient's reply (brief §4.2), used by the reception
// agent and the form step while a question is pending. It never changes an
// appointment's status on its own: a plain «da» confirms nothing (#73); the
// memento's «Confirm prezența» does (schedule/server/action-link.ts).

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
