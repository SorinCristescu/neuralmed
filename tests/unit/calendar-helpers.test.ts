import { describe, expect, it } from "vitest";

import {
  confirmationAlert,
  getAppointmentsBreakdown,
  getCalendarCells,
  getEventBlockStyle,
  getVisibleHours,
  groupAppointments,
  isWorkingHour,
  navigateDate,
  rangeText,
} from "@/components/features/schedule/calendar/helpers";
import type { CalendarAppointment } from "@/components/features/schedule/calendar/types";

// TASK-048: the calendar grid math — Monday-first cells (Romania), overlap
// packing, visible-hours widening, block positioning.

function appt(
  startsAt: string,
  endsAt: string,
  id = Math.random().toString(36).slice(2),
): CalendarAppointment {
  return {
    id,
    startsAt,
    endsAt,
    patientName: "P",
    patientRef: "r",
    patientPhone: null,
    rescheduled: false,
    forms: null,
    visitTypeId: "vt",
    visitTypeName: "V",
    status: "booked",
    channel: "staff",
    physician: { id: "d", name: "Dr", specialty: null },
  };
}

describe("getCalendarCells (Monday-first)", () => {
  it("July 2026 starts on Wednesday → 2 leading cells from June", () => {
    // 1 July 2026 is a Wednesday; Monday-first grid pads Mon+Tue from June.
    const cells = getCalendarCells(new Date(2026, 6, 15));
    expect(cells[0].currentMonth).toBe(false);
    expect(cells[0].day).toBe(29); // Mon 29 June
    expect(cells[1].day).toBe(30); // Tue 30 June
    expect(cells[2].currentMonth).toBe(true);
    expect(cells[2].day).toBe(1); // Wed 1 July
    expect(cells.length % 7).toBe(0);
  });

  it("a month starting on Monday has no leading cells", () => {
    // 1 June 2026 is a Monday.
    const cells = getCalendarCells(new Date(2026, 5, 10));
    expect(cells[0].currentMonth).toBe(true);
    expect(cells[0].day).toBe(1);
  });

  it("a month starting on Sunday pads 6 leading cells", () => {
    // 1 November 2026 is a Sunday → Monday-first shows 6 October days first.
    const cells = getCalendarCells(new Date(2026, 10, 5));
    expect(cells.slice(0, 6).every((c) => !c.currentMonth)).toBe(true);
    expect(cells[6].day).toBe(1);
  });
});

describe("groupAppointments (overlap packing)", () => {
  it("non-overlapping appointments share one column", () => {
    const groups = groupAppointments([
      appt("2026-07-08T09:00:00Z", "2026-07-08T09:30:00Z"),
      appt("2026-07-08T09:30:00Z", "2026-07-08T10:00:00Z"),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(2);
  });

  it("overlapping appointments split into columns", () => {
    const groups = groupAppointments([
      appt("2026-07-08T09:00:00Z", "2026-07-08T10:00:00Z"),
      appt("2026-07-08T09:30:00Z", "2026-07-08T10:30:00Z"),
    ]);
    expect(groups).toHaveLength(2);
  });
});

describe("getVisibleHours", () => {
  it("widens the window to include an early appointment", () => {
    const { hours, earliestEventHour } = getVisibleHours({ from: 8, to: 18 }, [
      appt("2026-07-08T05:30:00+03:00", "2026-07-08T06:00:00+03:00"),
    ]);
    expect(earliestEventHour).toBeLessThanOrEqual(
      new Date("2026-07-08T05:30:00+03:00").getHours(),
    );
    expect(hours[0]).toBe(earliestEventHour);
  });

  it("keeps the configured window when nothing falls outside", () => {
    const { earliestEventHour, latestEventHour } = getVisibleHours(
      { from: 8, to: 18 },
      [],
    );
    expect(earliestEventHour).toBe(8);
    expect(latestEventHour).toBe(18);
  });

  it("falls back to a full day for an inverted window (from >= to)", () => {
    // The settings popover lets from/to be picked independently; a 20→08
    // window with no widening event must not yield an empty (blank) grid.
    const { hours, earliestEventHour, latestEventHour } = getVisibleHours(
      { from: 20, to: 8 },
      [],
    );
    expect(earliestEventHour).toBe(0);
    expect(latestEventHour).toBe(24);
    expect(hours).toHaveLength(24);
  });
});

describe("getEventBlockStyle", () => {
  it("positions a block proportionally inside the visible range", () => {
    const day = new Date(2026, 6, 8);
    const start = new Date(2026, 6, 8, 10, 0, 0);
    const end = new Date(2026, 6, 8, 10, 30, 0);
    const style = getEventBlockStyle(
      appt(start.toISOString(), end.toISOString()),
      day,
      0,
      1,
      { from: 8, to: 18 },
    );
    // 10:00 in an 8–18 window → (120 / 600) = 20%
    expect(style.top).toBe("20%");
    expect(style.width).toBe("100%");
  });

  it("does not mutate the day argument", () => {
    const day = new Date(2026, 6, 8, 13, 45);
    const before = day.getTime();
    getEventBlockStyle(
      appt("2026-07-08T10:00:00Z", "2026-07-08T10:30:00Z"),
      day,
      0,
      1,
    );
    expect(day.getTime()).toBe(before);
  });
});

describe("isWorkingHour / navigateDate / rangeText", () => {
  const wh = {
    0: { from: 0, to: 0 },
    1: { from: 8, to: 18 },
    2: { from: 8, to: 18 },
    3: { from: 8, to: 18 },
    4: { from: 8, to: 18 },
    5: { from: 8, to: 18 },
    6: { from: 9, to: 13 },
  };

  it("Sunday is fully off; Wednesday 9 is on; Wednesday 19 is off", () => {
    const sunday = new Date(2026, 6, 12);
    const wednesday = new Date(2026, 6, 8);
    expect(isWorkingHour(sunday, 10, wh)).toBe(false);
    expect(isWorkingHour(wednesday, 9, wh)).toBe(true);
    expect(isWorkingHour(wednesday, 19, wh)).toBe(false);
  });

  it("navigateDate steps by the view unit", () => {
    const d = new Date(2026, 6, 8);
    expect(navigateDate(d, "day", "next").getDate()).toBe(9);
    expect(navigateDate(d, "week", "next").getDate()).toBe(15);
    expect(navigateDate(d, "month", "next").getMonth()).toBe(7);
    expect(navigateDate(d, "year", "previous").getFullYear()).toBe(2025);
  });

  it("week rangeText spans Monday–Sunday", () => {
    // 8 July 2026 is a Wednesday → week is Mon 6 – Sun 12 July.
    const text = rangeText("week", new Date(2026, 6, 8));
    expect(text).toMatch(/^6 iul/);
    expect(text).toMatch(/12 iul/);
  });
});

describe("confirmationAlert", () => {
  const start = "2026-10-19T10:00:00.000Z";
  const at = (iso: string) => new Date(iso);

  it("is quiet more than 30 minutes before a booked appointment", () => {
    expect(confirmationAlert({ status: "booked", startsAt: start }, at("2026-10-19T09:29:59Z"))).toBeNull();
  });

  it("calls for confirmation in the 30 minutes before it starts", () => {
    expect(confirmationAlert({ status: "booked", startsAt: start }, at("2026-10-19T09:30:00Z"))).toBe("call");
    expect(confirmationAlert({ status: "booked", startsAt: start }, at("2026-10-19T09:59:59Z"))).toBe("call");
  });

  it("marks it missed once the start time passes unconfirmed", () => {
    expect(confirmationAlert({ status: "booked", startsAt: start }, at("2026-10-19T10:00:00Z"))).toBe("missed");
  });

  it("keeps a no-show marked as missed, whatever the time", () => {
    expect(confirmationAlert({ status: "no_show", startsAt: start }, at("2026-10-19T09:45:00Z"))).toBe("missed");
    expect(confirmationAlert({ status: "no_show", startsAt: start }, at("2026-10-19T11:00:00Z"))).toBe("missed");
  });

  it("never alerts on a confirmed or completed appointment", () => {
    for (const status of ["confirmed", "completed"] as const) {
      expect(confirmationAlert({ status, startsAt: start }, at("2026-10-19T09:45:00Z"))).toBeNull();
      expect(confirmationAlert({ status, startsAt: start }, at("2026-10-19T11:00:00Z"))).toBeNull();
    }
  });
});

describe("getAppointmentsBreakdown", () => {
  it("splits the period's total by outcome, with cancelled and moved alongside", () => {
    const day = (h: number) => `2026-10-19T${String(h).padStart(2, "0")}:00:00`;
    const list = [
      { startsAt: day(9), status: "booked" as const, rescheduled: false },
      { startsAt: day(10), status: "confirmed" as const, rescheduled: true },
      { startsAt: day(11), status: "completed" as const, rescheduled: false },
      { startsAt: day(12), status: "no_show" as const, rescheduled: true },
      { startsAt: "2026-10-20T09:00:00", status: "booked" as const, rescheduled: false },
    ];
    const cancelled = [{ startsAt: day(13) }, { startsAt: "2026-10-21T09:00:00" }];
    expect(
      getAppointmentsBreakdown(list, cancelled, new Date(2026, 9, 19), "day"),
    ).toEqual({ total: 4, remaining: 2, completed: 1, noShow: 1, cancelled: 1, rescheduled: 2 });
  });
});
