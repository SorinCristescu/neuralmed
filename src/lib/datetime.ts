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
