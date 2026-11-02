// The live state of a Teleconsultație (#253, 5.4b). Pure and client-safe:
// the server computes it for Azi, the calendar and the bell (Q-C2), the
// Recepție sees only this (Q-D3), never what is said in the call.

/** The patient's page reports every 15 s; quiet for longer than this, they left. */
export const PATIENT_PRESENT_SECONDS = 40;

export type LiveState = "waiting" | "in_call" | "ended";

export function liveState(
  s: { patientLastSeenAt: Date | null; admittedAt: Date | null; endedAt: Date | null },
  now: Date = new Date(),
): LiveState | null {
  if (s.endedAt) return "ended";
  const present = s.patientLastSeenAt !== null && now.getTime() - s.patientLastSeenAt.getTime() <= PATIENT_PRESENT_SECONDS * 1000;
  if (!present) return null;
  return s.admittedAt ? "in_call" : "waiting";
}

/** The words for a state, the same for everyone who may see it. */
export const LIVE_LABEL: Record<LiveState, string> = {
  waiting: "În sala de așteptare",
  in_call: "În apel",
  ended: "Încheiată",
};

export function waitedMinutes(since: Date, now: Date = new Date()): number {
  return Math.max(1, Math.floor((now.getTime() - since.getTime()) / 60_000));
}

/** The doctor's quick messages to the waiting patient (Q-C5). Stored by key (0146). */
export const QUICK_MESSAGES = {
  late5: "Întârzii 5 minute.",
  soon: "Vă primesc imediat.",
  reconnect: "Vă rog să reîncercați conexiunea.",
} as const;

export type QuickMessage = keyof typeof QUICK_MESSAGES;

export function isQuickMessage(key: string): key is QuickMessage {
  return Object.hasOwn(QUICK_MESSAGES, key);
}

/** A message stays on the patient's screen this long: «întârzii 5 minute» is stale after that. */
const QUICK_MESSAGE_SHOWS_MS = 15 * 60_000;

export function quickMessageText(m: { key: string | null; at: Date | null }, now: Date = new Date()): string | null {
  if (!m.key || !m.at || !isQuickMessage(m.key)) return null;
  return now.getTime() - m.at.getTime() <= QUICK_MESSAGE_SHOWS_MS ? QUICK_MESSAGES[m.key] : null;
}
