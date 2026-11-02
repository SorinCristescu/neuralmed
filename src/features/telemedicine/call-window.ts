// When the way into a Teleconsultație is open (#253, Q-B4). Pure and
// client-safe: the patient's page, the doctor's button and the server's
// checks all use it. The Whereby room is created to end with the window.

/** The patient may enter 10 minutes before (Q-B4); the doctor too. */
export const JOIN_OPENS_MINUTES = 10;
/** A late start or a long consultation still fits: 30 minutes past the interval. */
export const JOIN_CLOSES_AFTER_MINUTES = 30;

export type CallWindowState = "early" | "open" | "closed";

export function callWindow(appt: { startsAt: Date; endsAt: Date }, now: Date = new Date()): CallWindowState {
  const opens = appt.startsAt.getTime() - JOIN_OPENS_MINUTES * 60_000;
  const closes = appt.endsAt.getTime() + JOIN_CLOSES_AFTER_MINUTES * 60_000;
  if (now.getTime() < opens) return "early";
  if (now.getTime() >= closes) return "closed";
  return "open";
}

export function roomEndsAt(appt: { endsAt: Date }): Date {
  return new Date(appt.endsAt.getTime() + JOIN_CLOSES_AFTER_MINUTES * 60_000);
}
