import { fromZonedTime } from "date-fns-tz";

import type { DemoAt } from "@/lib/demo/blueprint/types";

// Re-dating (docs/plans/cabinet-demo.md §Step 5: "every date stored as an
// offset from today").
//
// The clinical stories are AUTHORED with calendar dates, as of the Monday
// below, because that is how a clinician writes and checks a chart. At build
// time every date moves by the same whole number of WEEKS — the distance from
// that Monday to the Monday of today's week — so:
//   - weekdays survive (a Tuesday consultation stays a Tuesday, never a
//     Sunday), and the most recent consultation is always in the past;
//   - intervals inside a story (4 months between controls, 3 days between a
//     blood draw and the visit) never change;
//   - the same `today` always gives the same dates.
// Dates written inside free text ("Profil lipidic din 05.10.2025", "în iunie
// 2025") move with them — see shiftText.

export const DEMO_TIMEZONE = "Europe/Bucharest";

/** The Monday the stories are written "as of". */
export const AUTHORED_MONDAY = "2026-10-05";

const DAY_MS = 86_400_000;

/** "YYYY-MM-DD" → UTC midnight ms (calendar arithmetic only). */
function dayMs(date: string): number {
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
}

function fromDayMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return fromDayMs(dayMs(date) + days * DAY_MS);
}

/** Whole days from `from` to `to`. */
export function diffDays(from: string, to: string): number {
  return Math.round((dayMs(to) - dayMs(from)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday (tier1.member_availability.weekday). */
export function weekday(date: string): number {
  return new Date(dayMs(date)).getUTCDay();
}

export function isWorkday(date: string): boolean {
  const d = weekday(date);
  return d >= 1 && d <= 5;
}

/** Today's calendar date and wall-clock minute in Bucharest. */
export function bucharestNow(instant: Date): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEMO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minute: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

/** The shift, in days, from authored dates to this week. Always ×7. */
export function weekShift(todayDate: string): number {
  const monday = addDays(todayDate, -((weekday(todayDate) + 6) % 7));
  return diffDays(AUTHORED_MONDAY, monday);
}

export function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export function timeOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** The instant of a blueprint moment. */
export function instantOf(todayDate: string, at: DemoAt): Date {
  return fromZonedTime(`${addDays(todayDate, at.day)}T${at.time}:00`, DEMO_TIMEZONE);
}

/** The ISO date of a blueprint day offset. */
export function dateOf(todayDate: string, day: number): string {
  return addDays(todayDate, day);
}

/**
 * A re-dater bound to one `today`: authored dates/moments in, offsets out.
 * Authored moments are "YYYY-MM-DDTHH:MM"; a trailing "+03:00"-style offset
 * (the legacy profiles carry one) is ignored — the wall clock is what counts.
 */
export function redater(todayDate: string) {
  const shift = weekShift(todayDate);
  const day = (authored: string) => diffDays(todayDate, addDays(authored.slice(0, 10), shift));
  return {
    shift,
    day,
    dayOrNull: (authored: string | null | undefined) => (authored ? day(authored) : null),
    at: (authored: string): DemoAt => ({
      day: day(authored),
      time: authored.length >= 16 ? authored.slice(11, 16) : "12:00",
    }),
    text: (s: string) => shiftText(s, shift),
  };
}

// ---------------------------------------------------------------------------
// Dates inside free text
// ---------------------------------------------------------------------------

const MONTHS = [
  "ianuarie",
  "februarie",
  "martie",
  "aprilie",
  "mai",
  "iunie",
  "iulie",
  "august",
  "septembrie",
  "octombrie",
  "noiembrie",
  "decembrie",
];
const M = MONTHS.join("|");
const TEXT_DATE = new RegExp(
  `\\b(\\d{2})\\.(\\d{2})\\.(\\d{4})\\b|\\b(\\d{1,2}) (${M})(?: (\\d{4}))?\\b|\\b(${M}) (\\d{4})\\b`,
  "g",
);

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/**
 * Move every date written in `text` by `shift` days. Understands
 * "05.10.2025", "8 iulie 2026", "4 iulie" (year inferred: the latest one not
 * after AUTHORED_MONDAY) and "iunie 2025" (a month: its 15th moves). Bare
 * years ("din 2012") are left alone — a shift of weeks does not change them
 * meaningfully, and "since 2012" must not become "since 2013".
 */
export function shiftText(text: string, shift: number): string {
  if (shift === 0) return text;
  return text.replace(TEXT_DATE, (match, dd, mm, yyyy, d2, mon2, y2, mon3, y3) => {
    if (dd) {
      const out = addDays(iso(Number(yyyy), Number(mm), Number(dd)), shift);
      return `${out.slice(8, 10)}.${out.slice(5, 7)}.${out.slice(0, 4)}`;
    }
    if (d2) {
      const m = MONTHS.indexOf(mon2) + 1;
      let y = y2 ? Number(y2) : Number(AUTHORED_MONDAY.slice(0, 4));
      if (!y2 && iso(y, m, Number(d2)) > AUTHORED_MONDAY) y -= 1;
      const out = addDays(iso(y, m, Number(d2)), shift);
      const word = `${Number(out.slice(8, 10))} ${MONTHS[Number(out.slice(5, 7)) - 1]}`;
      return y2 ? `${word} ${out.slice(0, 4)}` : word;
    }
    if (mon3) {
      const out = addDays(iso(Number(y3), MONTHS.indexOf(mon3) + 1, 15), shift);
      return `${MONTHS[Number(out.slice(5, 7)) - 1]} ${out.slice(0, 4)}`;
    }
    return match;
  });
}
