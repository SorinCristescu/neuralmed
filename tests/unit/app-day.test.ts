import { describe, expect, it } from "vitest";

import { addAppDays, appDayKey, appDayOf, appDayStart } from "@/lib/datetime";

// Romania's day, wherever the server runs (UTC on Vercel). Ticket #98: the
// assistant's "today" used the server's midnight, so between 00:00 and
// 02:00/03:00 in Bucharest "today" was still yesterday.

describe("appDayKey", () => {
  it("names Romania's day of an instant, also just after midnight", () => {
    // 00:30 on 27 Oct in Bucharest is still 26 Oct in UTC.
    expect(appDayKey(new Date("2026-10-26T22:30:00Z"))).toBe("2026-10-27");
    expect(appDayKey(new Date("2026-10-26T21:59:00Z"))).toBe("2026-10-26");
    // Summer: +03:00.
    expect(appDayKey(new Date("2026-07-14T21:30:00Z"))).toBe("2026-07-15");
  });
});

describe("appDayStart / addAppDays", () => {
  it("starts a day at Bucharest midnight, in either season", () => {
    expect(appDayStart("2026-10-27").toISOString()).toBe("2026-10-26T22:00:00.000Z");
    expect(appDayStart("2026-07-15").toISOString()).toBe("2026-07-14T21:00:00.000Z");
  });

  it("counts calendar days across the change of hour", () => {
    expect(addAppDays("2026-10-24", 1)).toBe("2026-10-25");
    expect(addAppDays("2026-10-31", 1)).toBe("2026-11-01");
    // 25 Oct 2026 lasts 25 hours in Bucharest.
    const len = appDayStart(addAppDays("2026-10-25", 1)).getTime() - appDayStart("2026-10-25").getTime();
    expect(len).toBe(25 * 3_600_000);
  });
});

describe("appDayOf", () => {
  it("takes a plain day as it is, and a time by Romania's day", () => {
    expect(appDayOf("2026-10-27")).toBe("2026-10-27");
    expect(appDayOf("2026-10-27T00:30:00")).toBe("2026-10-27");
    expect(appDayOf("2026-10-26T22:30:00Z")).toBe("2026-10-27");
    expect(appDayOf("mâine")).toBeNull();
  });
});
