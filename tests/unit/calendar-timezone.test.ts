import { parseISO } from "date-fns";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { bookingWallTime } from "@/components/features/schedule/calendar/helpers";
import { appInstant } from "@/features/schedule/appInstant";
import { parseAppInstant, toAppWallIso, wallIsoOf } from "@/lib/datetime";

// Spec #1 / ticket #3: the calendar works in Romania's time, whatever time
// zone the member's browser is in. The browser here is in New York.
// 23 Oct 2026: Bucharest is UTC+3, New York UTC-4.

const original = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "America/New_York";
});
afterAll(() => {
  process.env.TZ = original;
});

describe("calendar time zone", () => {
  it("a 10:00 booking made from a New York browser is saved at 10:00 Romania time", () => {
    const sent = bookingWallTime("2026-10-23", "10:00");
    expect(sent).toBe("2026-10-23T10:00:00");
    expect(parseAppInstant(sent!).toISOString()).toBe("2026-10-23T07:00:00.000Z");
  });

  it("shows a stored appointment at its Romania time", () => {
    const wall = toAppWallIso("2026-10-23T07:00:00.000Z");
    expect(wall).toBe("2026-10-23T10:00:00");
    const shown = parseISO(wall);
    expect([shown.getHours(), shown.getMinutes()]).toEqual([10, 0]);
  });

  it("a drop on the 10:00 row sends 10:00 Romania time", () => {
    const dropped = new Date(2026, 9, 23, 10, 0, 0, 0);
    expect(parseAppInstant(wallIsoOf(dropped)).toISOString()).toBe("2026-10-23T07:00:00.000Z");
  });

  it("still reads an instant that carries its offset as that instant", () => {
    expect(parseAppInstant("2026-10-23T07:00:00.000Z").toISOString()).toBe("2026-10-23T07:00:00.000Z");
    expect(parseAppInstant("2026-10-23T10:00:00+03:00").toISOString()).toBe("2026-10-23T07:00:00.000Z");
  });

  it("the server field turns the sent wall time into the UTC instant", () => {
    expect(appInstant.parse(bookingWallTime("2026-10-23", "10:00"))).toBe("2026-10-23T07:00:00.000Z");
    expect(appInstant.safeParse("not a date").success).toBe(false);
  });

  it("refuses an hour that does not exist in Romania (spring forward)", () => {
    // 29 Mar 2026: Romania's clocks jump from 03:00 to 04:00.
    expect(bookingWallTime("2026-03-29", "03:30")).toBeNull();
    expect(bookingWallTime("2026-03-29", "04:30")).toBe("2026-03-29T04:30:00");
  });

  it("refuses an empty or impossible time", () => {
    expect(bookingWallTime("", "10:00")).toBeNull();
    expect(bookingWallTime("2026-10-23", "")).toBeNull();
    expect(bookingWallTime("2026-13-40", "10:00")).toBeNull();
  });
});

describe("the calendar page's first range", () => {
  it("starts at midnight Romania time, as an instant", async () => {
    const { rangeForView } = await import("@/components/features/schedule/calendar/helpers");
    const { fromAppTime } = await import("@/lib/datetime");
    const wall = rangeForView("day", new Date(2026, 9, 23, 12));
    expect(fromAppTime(wall.from).toISOString()).toBe("2026-10-22T21:00:00.000Z");
  });
});
