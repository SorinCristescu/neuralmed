import { format } from "date-fns";
import { ro } from "date-fns/locale";
import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";

/**
 * All practices operate in Romania. Timestamps are stored in UTC and
 * converted to/from this zone at the display/input boundary only.
 */
export const APP_TIMEZONE = "Europe/Bucharest";

/** Convert a UTC instant to a Date whose fields read as Europe/Bucharest wall time. */
export function toAppTime(utcDate: Date | string): Date {
  return toZonedTime(utcDate, APP_TIMEZONE);
}

/** Convert Europe/Bucharest wall time to the UTC instant it represents. */
export function fromAppTime(wallTime: Date | string): Date {
  return fromZonedTime(wallTime, APP_TIMEZONE);
}

/** Format a UTC instant in Europe/Bucharest wall time with Romanian locale. */
export function formatAppTime(
  utcDate: Date | string,
  formatStr = "d MMMM yyyy, HH:mm",
): string {
  return format(toAppTime(utcDate), formatStr, { locale: ro });
}

// ── Wall time (the staff calendar, spec #1 / ticket #3) ──────────────────────
// The calendar runs in the browser but must show and book Romania's time
// wherever the member is. It holds "wall time": Dates whose browser-local
// fields read as Europe/Bucharest. Instants become wall time on the way in
// (toAppWallIso) and leave as a wall string without an offset (wallIsoOf),
// which the server reads as Bucharest time (parseAppInstant).

const WALL = "yyyy-MM-dd'T'HH:mm:ss";

/** A UTC instant → its Europe/Bucharest wall time, "2026-10-23T10:00:00". */
export function toAppWallIso(utcDate: Date | string): string {
  return formatInTimeZone(utcDate, APP_TIMEZONE, WALL);
}

/** A wall-time Date (browser-local fields) → "2026-10-23T10:00:00". */
export function wallIsoOf(wallTime: Date): string {
  return format(wallTime, WALL);
}

/**
 * Server side: a timestamp from a client. One with an offset ("Z",
 * "+03:00") is that instant; one without is Europe/Bucharest wall time.
 */
export function parseAppInstant(value: string): Date {
  return /(Z|[+-]\d{2}:?\d{2})$/i.test(value) ? new Date(value) : fromAppTime(value);
}

/** Now, as Romania wall time — the calendar's "now" and "today". */
export function appNow(): Date {
  return toAppTime(new Date());
}

/** A wall-time Date falls on Romania's today. */
export function isAppToday(wallTime: Date): boolean {
  const now = appNow();
  return (
    wallTime.getFullYear() === now.getFullYear() &&
    wallTime.getMonth() === now.getMonth() &&
    wallTime.getDate() === now.getDate()
  );
}

// ── Romania's day (ticket #98) ───────────────────────────────────────────────
// "Today", "tomorrow" and day ranges are Romania's calendar days, whatever the
// server's clock: Vercel runs in UTC, so its midnight is 02:00 or 03:00 in
// Bucharest and an early-morning "today" used to be yesterday. Days are named
// by their key ("2026-10-27") and turned into instants only at the edges.

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Romania's calendar day of an instant, "2026-10-27". */
export function appDayKey(instant: Date | string): string {
  return formatInTimeZone(instant, APP_TIMEZONE, "yyyy-MM-dd");
}

/** The instant Romania's day `dayKey` begins (Bucharest midnight). */
export function appDayStart(dayKey: string): Date {
  return fromAppTime(`${dayKey}T00:00:00`);
}

/** The calendar day `n` days after `dayKey` (a day may last 23 or 25 hours). */
export function addAppDays(dayKey: string, n: number): string {
  const d = new Date(`${dayKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Romania's day named by a value from a client or a model: a plain day as it
 * is; a UTC stamp ("…Z") by the day it falls on in Bucharest; any other time
 * by its own date (the wall clock is Romania's, whatever offset is written —
 * lib/modelInstant.ts). Null when it is not a date.
 */
export function appDayOf(value: string): string | null {
  const text = value.trim();
  if (DAY_KEY.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    if (/Z$/i.test(text)) {
      const at = new Date(text);
      return Number.isNaN(at.getTime()) ? null : appDayKey(at);
    }
    return text.slice(0, 10);
  }
  return null;
}
