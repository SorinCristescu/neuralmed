import { createHmac, timingSafeEqual } from "node:crypto";

// Prospect access to the demo app (docs/plans/demo-lansare-si-linkuri.md and
// the rules in docs/plans/acces-demo-prospecti.md). Pure: the token, the
// state of an access and the issue/re-send decision. The DB and Clerk side
// lives in server/access.ts.

/** An access is valid this many days from issue. */
export const ACCESS_DAYS = 14;
/** At most this many accesses per e-mail inside CAP_WINDOW_DAYS. */
export const ACCESS_CAP = 2;
export const CAP_WINDOW_DAYS = 90;
/** The same link is re-sent at most once per this interval. */
export const RESEND_GAP_MS = 3_600_000;
/** A confirmed meeting extends the access only when it is this close. */
const MAX_MEETING_AHEAD_DAYS = 60;

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const mac = (id: string, secret: string) =>
  createHmac("sha256", secret).update(`demo-access:${id}`).digest("base64url");

// The link carries the access id and its HMAC. Nothing secret is stored, so
// re-sending the same link is recomputing it; revoking is a DB column.
export function signAccessToken(id: string, secret: string): string {
  return `${id}.${mac(id, secret)}`;
}

/** The access id, or null for anything not signed with this secret. */
export function verifyAccessToken(token: string, secret: string): string | null {
  const [id, sig, ...rest] = token.split(".");
  if (rest.length > 0 || !id || !sig || !UUID.test(id)) return null;
  const want = Buffer.from(mac(id, secret));
  const got = Buffer.from(sig);
  return got.length === want.length && timingSafeEqual(got, want) ? id : null;
}

export type AccessState = "active" | "expired" | "revoked";

export function accessState(
  a: { expiresAt: Date; revokedAt: Date | null },
  now: Date,
): AccessState {
  if (a.revokedAt) return "revoked";
  return a.expiresAt.getTime() > now.getTime() ? "active" : "expired";
}

export type IssueDecision =
  | { kind: "new"; expiresAt: Date }
  | { kind: "resend" }
  | { kind: "throttled" }
  | { kind: "cap" };

// `open`: the e-mail's active access, if any. `issuedInWindow`: accesses
// issued to the e-mail in the last CAP_WINDOW_DAYS, the open one included.
export function decideIssue(input: {
  open: { lastSentAt: Date | null } | null;
  issuedInWindow: number;
  now: Date;
  /** Staff chose to issue past the cap (Cereri demo → «Trimite oricum»).
   *  It lifts the cap only: an open access is still re-sent, not doubled. */
  override?: boolean;
}): IssueDecision {
  const { open, issuedInWindow, now } = input;
  if (open) {
    const last = open.lastSentAt?.getTime() ?? 0;
    return now.getTime() - last < RESEND_GAP_MS ? { kind: "throttled" } : { kind: "resend" };
  }
  if (issuedInWindow >= ACCESS_CAP && !input.override) return { kind: "cap" };
  return { kind: "new", expiresAt: new Date(now.getTime() + ACCESS_DAYS * DAY_MS) };
}

// When the team confirms a meeting, the access lasts until the meeting day +
// ACCESS_DAYS (end of that day, Bucharest) if that is later. Never on
// submission, never shorter, and not for a meeting months away. The request
// stores the prospect's preferred days, not the agreed one, so the latest of
// them is used.
export function expiryAfterConfirm(current: Date, meetingDays: string[], now: Date): Date {
  const latest = [...meetingDays].sort().at(-1);
  if (!latest) return current;
  const meeting = endOfDayBucharest(latest);
  if (meeting.getTime() - now.getTime() > MAX_MEETING_AHEAD_DAYS * DAY_MS) return current;
  const extended = new Date(meeting.getTime() + ACCESS_DAYS * DAY_MS);
  return extended > current ? extended : current;
}

// 23:59:59.999 Europe/Bucharest on a yyyy-mm-dd day, as an instant.
function endOfDayBucharest(isoDay: string): Date {
  const utc = new Date(`${isoDay}T23:59:59.999Z`);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Bucharest",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(utc);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const local = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"), 999);
  return new Date(utc.getTime() - (local - utc.getTime()));
}
