import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  differenceInDays,
  differenceInMinutes,
  eachDayOfInterval,
  endOfDay,
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  isSameDay,
  isSameMonth,
  isSameWeek,
  isSameYear,
  isWithinInterval,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subWeeks,
  subYears,
} from "date-fns";
import { ro } from "date-fns/locale";

import { appNow, parseAppInstant, toAppWallIso } from "@/lib/datetime";

import type {
  CalendarAppointment,
  ICalendarCell,
  TCalendarView,
  TVisibleHours,
  TWorkingHours,
} from "./types";

// Ported from big-calendar's helpers with two locale adaptations: weeks start
// on MONDAY (Romania) and all range labels format through the ro locale.

export const WEEK_OPTS = { weekStartsOn: 1 as const };

// The fetch window a (view, date) pair needs. Shared by the server page
// (initial fetch) and the client provider (ensureRange) — it lives HERE, in
// a directive-free module, because a "use client" export is a client
// REFERENCE on the server and cannot be called there.
/** ?date= as "YYYY-MM-DD" when it names a real day, else null. */
export function dayParam(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  return day.getFullYear() === y && day.getMonth() === m - 1 && day.getDate() === d ? value : null;
}

/** A dayParam day as a Date at local noon (clear of any midnight edge). */
export function dateFromDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function rangeForView(view: TCalendarView, date: Date) {
  switch (view) {
    case "year":
      return { from: startOfYear(date), to: endOfYear(date) };
    case "week":
      return {
        from: startOfWeek(date, WEEK_OPTS),
        to: endOfWeek(date, WEEK_OPTS),
      };
    case "day":
      return { from: startOfDay(date), to: endOfDay(date) };
    default: // month + agenda need the whole grid incl. adjacent-month cells
      return {
        from: startOfWeek(startOfMonth(date), WEEK_OPTS),
        to: endOfWeek(endOfMonth(date), WEEK_OPTS),
      };
  }
}

// ── Header ──────────────────────────────────────────────────────────────────

export function rangeText(view: TCalendarView, date: Date) {
  const fmt = "d MMM yyyy";
  let start: Date;
  let end: Date;

  switch (view) {
    case "agenda":
    case "month":
      start = startOfMonth(date);
      end = endOfMonth(date);
      break;
    case "year":
      start = startOfYear(date);
      end = endOfYear(date);
      break;
    case "week":
      start = startOfWeek(date, WEEK_OPTS);
      end = endOfWeek(date, WEEK_OPTS);
      break;
    case "day":
      return format(date, fmt, { locale: ro });
  }

  return `${format(start, fmt, { locale: ro })} – ${format(end, fmt, { locale: ro })}`;
}

export function navigateDate(
  date: Date,
  view: TCalendarView,
  direction: "previous" | "next",
): Date {
  const operations = {
    agenda: direction === "next" ? addMonths : subMonths,
    year: direction === "next" ? addYears : subYears,
    month: direction === "next" ? addMonths : subMonths,
    week: direction === "next" ? addWeeks : subWeeks,
    day: direction === "next" ? addDays : subDays,
  };
  return operations[view](date, 1);
}

export function getAppointmentsCount(
  appointments: CalendarAppointment[],
  date: Date,
  view: TCalendarView,
): number {
  const compareFns = {
    agenda: isSameMonth,
    year: isSameYear,
    day: isSameDay,
    week: (a: Date, b: Date) => isSameWeek(a, b, WEEK_OPTS),
    month: isSameMonth,
  };
  return appointments.filter((a) => compareFns[view](parseISO(a.startsAt), date))
    .length;
}

// ── Week / day views ────────────────────────────────────────────────────────

export function getCurrentAppointments(appointments: CalendarAppointment[]) {
  const now = appNow();
  return appointments.filter((a) =>
    isWithinInterval(now, { start: parseISO(a.startsAt), end: parseISO(a.endsAt) }),
  );
}

// Pack overlapping appointments into columns (greedy, by start time).
export function groupAppointments(dayAppointments: CalendarAppointment[]) {
  const sorted = [...dayAppointments].sort(
    (a, b) => parseISO(a.startsAt).getTime() - parseISO(b.startsAt).getTime(),
  );
  const groups: CalendarAppointment[][] = [];

  for (const appointment of sorted) {
    const start = parseISO(appointment.startsAt);
    let placed = false;
    for (const group of groups) {
      const last = group[group.length - 1];
      if (start >= parseISO(last.endsAt)) {
        group.push(appointment);
        placed = true;
        break;
      }
    }
    if (!placed) groups.push([appointment]);
  }
  return groups;
}

export function getEventBlockStyle(
  appointment: CalendarAppointment,
  day: Date,
  groupIndex: number,
  groupSize: number,
  visibleHoursRange?: { from: number; to: number },
) {
  const startDate = parseISO(appointment.startsAt);
  const dayStart = startOfDay(day);
  const eventStart = startDate < dayStart ? dayStart : startDate;
  const startMinutes = differenceInMinutes(eventStart, dayStart);

  let top;
  if (visibleHoursRange) {
    const visibleStartMinutes = visibleHoursRange.from * 60;
    const visibleRangeMinutes = visibleHoursRange.to * 60 - visibleStartMinutes;
    top = ((startMinutes - visibleStartMinutes) / visibleRangeMinutes) * 100;
  } else {
    top = (startMinutes / 1440) * 100;
  }

  const width = 100 / groupSize;
  const left = groupIndex * width;
  return { top: `${top}%`, width: `${width}%`, left: `${left}%` };
}

export function isWorkingHour(
  day: Date,
  hour: number,
  workingHours: TWorkingHours,
) {
  const dayHours = workingHours[day.getDay()];
  if (!dayHours) return false;
  return hour >= dayHours.from && hour < dayHours.to;
}

export function getVisibleHours(
  visibleHours: TVisibleHours,
  singleDayAppointments: CalendarAppointment[],
) {
  // If an appointment falls outside the configured window, widen to show it.
  let earliestEventHour = visibleHours.from;
  let latestEventHour = visibleHours.to;

  for (const a of singleDayAppointments) {
    const startHour = parseISO(a.startsAt).getHours();
    const end = parseISO(a.endsAt);
    const endHour = end.getHours() + (end.getMinutes() > 0 ? 1 : 0);
    if (startHour < earliestEventHour) earliestEventHour = startHour;
    if (endHour > latestEventHour) latestEventHour = endHour;
  }

  latestEventHour = Math.min(latestEventHour, 24);
  // A misconfigured window (from >= to, e.g. 20→08) with no widening event
  // would yield a negative length → empty hours → a blank grid. Fall back to
  // a full day so every appointment stays visible.
  if (latestEventHour <= earliestEventHour) {
    earliestEventHour = 0;
    latestEventHour = 24;
  }
  const hours = Array.from(
    { length: latestEventHour - earliestEventHour },
    (_, i) => i + earliestEventHour,
  );
  return { hours, earliestEventHour, latestEventHour };
}

// ── Month view ──────────────────────────────────────────────────────────────

export function getCalendarCells(selectedDate: Date): ICalendarCell[] {
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  // Monday-first: JS getDay() 0=Sunday → 6, 1=Monday → 0, …
  const firstDayOfMonth = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInPrevMonth = new Date(year, month, 0).getDate();
  const totalDays = firstDayOfMonth + daysInMonth;

  const prevMonthCells = Array.from({ length: firstDayOfMonth }, (_, i) => ({
    day: daysInPrevMonth - firstDayOfMonth + i + 1,
    currentMonth: false,
    date: new Date(year, month - 1, daysInPrevMonth - firstDayOfMonth + i + 1),
  }));

  const currentMonthCells = Array.from({ length: daysInMonth }, (_, i) => ({
    day: i + 1,
    currentMonth: true,
    date: new Date(year, month, i + 1),
  }));

  const nextMonthCells = Array.from(
    { length: (7 - (totalDays % 7)) % 7 },
    (_, i) => ({
      day: i + 1,
      currentMonth: false,
      date: new Date(year, month + 1, i + 1),
    }),
  );

  return [...prevMonthCells, ...currentMonthCells, ...nextMonthCells];
}

export function calculateMonthEventPositions(
  multiDayAppointments: CalendarAppointment[],
  singleDayAppointments: CalendarAppointment[],
  selectedDate: Date,
) {
  const monthStart = startOfMonth(selectedDate);
  const monthEnd = endOfMonth(selectedDate);

  const positions: { [key: string]: number } = {};
  const occupied: { [key: string]: boolean[] } = {};

  eachDayOfInterval({ start: monthStart, end: monthEnd }).forEach((day) => {
    occupied[day.toISOString()] = [false, false, false];
  });

  const sorted = [
    ...[...multiDayAppointments].sort((a, b) => {
      const aDur = differenceInDays(parseISO(a.endsAt), parseISO(a.startsAt));
      const bDur = differenceInDays(parseISO(b.endsAt), parseISO(b.startsAt));
      return (
        bDur - aDur || parseISO(a.startsAt).getTime() - parseISO(b.startsAt).getTime()
      );
    }),
    ...[...singleDayAppointments].sort(
      (a, b) => parseISO(a.startsAt).getTime() - parseISO(b.startsAt).getTime(),
    ),
  ];

  for (const appointment of sorted) {
    const start = parseISO(appointment.startsAt);
    const end = parseISO(appointment.endsAt);
    const days = eachDayOfInterval({
      start: start < monthStart ? monthStart : start,
      end: end > monthEnd ? monthEnd : end,
    });

    let position = -1;
    for (let i = 0; i < 3; i++) {
      if (
        days.every((day) => {
          const dayPositions = occupied[startOfDay(day).toISOString()];
          return dayPositions && !dayPositions[i];
        })
      ) {
        position = i;
        break;
      }
    }

    if (position !== -1) {
      for (const day of days) {
        const key = startOfDay(day).toISOString();
        if (occupied[key]) occupied[key][position] = true;
      }
      positions[appointment.id] = position;
    }
  }

  return positions;
}

export function getMonthCellAppointments(
  date: Date,
  appointments: CalendarAppointment[],
  positions: Record<string, number>,
) {
  const forDate = appointments.filter((a) => {
    const start = parseISO(a.startsAt);
    const end = parseISO(a.endsAt);
    return (
      (date >= start && date <= end) ||
      isSameDay(date, start) ||
      isSameDay(date, end)
    );
  });

  return forDate
    .map((a) => ({
      ...a,
      position: positions[a.id] ?? -1,
      isMultiDay: !isSameDay(parseISO(a.startsAt), parseISO(a.endsAt)),
    }))
    .sort((a, b) => {
      if (a.isMultiDay && !b.isMultiDay) return -1;
      if (!a.isMultiDay && b.isMultiDay) return 1;
      return a.position - b.position;
    });
}

// ── Confirmation alert ─────────────────────────────────────────────────────
// A BOOKED (never confirmed) appointment needs a confirmation call. From 30
// minutes before it starts the calendar pulses it orange↔red so reception
// sees it; once the start time passes without a confirmation it settles to a
// still orange border — "did not come". The status follows on the server: the
// mark-no-shows job sets it to no_show, which keeps the orange border.
export const CONFIRMATION_WINDOW_MIN = 30;

export type ConfirmationAlert = "call" | "missed" | null;

export function confirmationAlert(
  appointment: Pick<CalendarAppointment, "status" | "startsAt">,
  now: Date,
): ConfirmationAlert {
  // Marked absent (features/schedule/server/no-show.ts): the orange border
  // stays as the record of who did not come.
  if (appointment.status === "no_show") return "missed";
  if (appointment.status !== "booked") return null;
  const start = new Date(appointment.startsAt).getTime();
  const t = now.getTime();
  if (t >= start) return "missed";
  if (t >= start - CONFIRMATION_WINDOW_MIN * 60_000) return "call";
  return null;
}

/** The class that draws the alert over the status colour. */
/**
 * The contextual hint on an appointment card (#197): the alert first, since
 * that is the one thing to act on; then whether the card can be dragged.
 * `move` is what dragging changes in this view (hour or day), or null where
 * the view has no dragging (agenda).
 */
export function appointmentCardHint(
  appointment: CalendarAppointment,
  alert: ConfirmationAlert,
  move: "hour" | "day" | null,
): string {
  if (alert === "call") return "Neconfirmată și începe curând: sunați pacientul";
  if (alert === "missed") {
    return appointment.status === "no_show"
      ? "Pacientul nu s-a prezentat"
      : "Ora a trecut fără confirmare";
  }
  // Finished or no-show: history, not draggable (dnd.tsx; the server agrees).
  const frozen = appointment.status === "completed" || appointment.status === "no_show";
  if (!move || frozen) return "Deschide detaliile programării";
  return move === "hour"
    ? "Detaliile programării; trageți cardul ca s-o mutați la altă oră"
    : "Detaliile programării; trageți cardul ca s-o mutați în altă zi";
}

const STEP: Record<TCalendarView, [previous: string, next: string]> = {
  day: ["Ziua anterioară", "Ziua următoare"],
  week: ["Săptămâna anterioară", "Săptămâna următoare"],
  month: ["Luna anterioară", "Luna următoare"],
  year: ["Anul anterior", "Anul următor"],
  // navigateDate steps the agenda by a month.
  agenda: ["Luna anterioară", "Luna următoare"],
};

/** What the header's arrows step by in this view. */
export function stepHint(view: TCalendarView, direction: "previous" | "next"): string {
  return STEP[view][direction === "previous" ? 0 : 1];
}

export function confirmationAlertClass(alert: ConfirmationAlert): string {
  return alert === "call"
    ? "nm-confirm-call"
    : alert === "missed"
      ? "nm-confirm-missed"
      : "";
}

// ── Header breakdown ───────────────────────────────────────────────────────
// What the period's total is made of. remaining + completed + noShow = total
// (the live appointments the calendar draws); cancelled sit outside the total
// because a cancelled appointment is no longer on the calendar; rescheduled
// is a property, not a status — a moved appointment is also counted in one of
// the three.
export type AppointmentsBreakdown = {
  total: number;
  remaining: number;
  completed: number;
  noShow: number;
  cancelled: number;
  rescheduled: number;
};

const PERIOD_MATCH: Record<TCalendarView, (a: Date, b: Date) => boolean> = {
  agenda: isSameMonth,
  year: isSameYear,
  day: isSameDay,
  week: (a, b) => isSameWeek(a, b, WEEK_OPTS),
  month: isSameMonth,
};

export function getAppointmentsBreakdown(
  appointments: Pick<CalendarAppointment, "startsAt" | "status" | "rescheduled">[],
  cancelled: { startsAt: string }[],
  date: Date,
  view: TCalendarView,
): AppointmentsBreakdown {
  const inPeriod = (iso: string) => PERIOD_MATCH[view](parseISO(iso), date);
  const live = appointments.filter((a) => inPeriod(a.startsAt));
  return {
    total: live.length,
    remaining: live.filter((a) => a.status === "booked" || a.status === "confirmed").length,
    completed: live.filter((a) => a.status === "completed").length,
    noShow: live.filter((a) => a.status === "no_show").length,
    cancelled: cancelled.filter((c) => inPeriod(c.startsAt)).length,
    rescheduled: live.filter((a) => a.rescheduled).length,
  };
}

/**
 * The start a booking or reschedule dialog sends: the picked day and hour as
 * Romania wall time ("2026-10-23T10:00:00"), never an instant computed in
 * the browser's own time zone. Null when either is missing or impossible.
 */
export function bookingWallTime(dateStr: string, timeStr: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(timeStr)) return null;
  const local = new Date(`${dateStr}T${timeStr}`);
  if (Number.isNaN(local.getTime()) || format(local, "yyyy-MM-dd") !== dateStr) return null;
  const wall = `${dateStr}T${timeStr}:00`;
  // An hour Romania skips when clocks go forward (last Sunday of March,
  // 03:00–04:00) does not exist: it would be saved an hour later.
  return toAppWallIso(parseAppInstant(wall)) === wall ? wall : null;
}
