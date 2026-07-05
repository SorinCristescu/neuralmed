import { format } from "date-fns";
import { ro } from "date-fns/locale";
import { fromZonedTime, toZonedTime } from "date-fns-tz";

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
