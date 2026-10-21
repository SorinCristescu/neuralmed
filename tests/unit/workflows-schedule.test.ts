import { describe, expect, it } from "vitest";

import { describeCron, nextRuns, SCHEDULE_PRESETS, validateCron } from "@/features/workflows/schedule";

// Schedules for Automatizări (docs/plans/automatizari.md, step 11), always
// in Europe/Bucharest.

describe("nextRuns", () => {
  it("keeps 09:00 Bucharest across the October time change", () => {
    const runs = nextRuns("0 9 * * *", new Date("2026-10-24T08:00:00Z"), 3);
    expect(runs.map((d) => d.toISOString())).toEqual([
      "2026-10-25T07:00:00.000Z", // EET from 25 Oct
      "2026-10-26T07:00:00.000Z",
      "2026-10-27T07:00:00.000Z",
    ]);
  });

  it("is strictly after the given time", () => {
    const [next] = nextRuns("0 9 * * *", new Date("2026-10-21T06:00:00Z"), 1); // exactly 09:00 EEST
    expect(next.toISOString()).toBe("2026-10-22T06:00:00.000Z");
  });

  it("handles weekly schedules", () => {
    const [next] = nextRuns("0 8 * * 1", new Date("2026-10-21T10:00:00Z"), 1); // Wednesday
    expect(next.toISOString()).toBe("2026-10-26T06:00:00.000Z"); // Monday 08:00 EET
  });
});

describe("validateCron", () => {
  it("accepts five-field expressions and every preset", () => {
    expect(validateCron("*/15 * * * *")).toBeNull();
    for (const p of SCHEDULE_PRESETS) expect(validateCron(p.cron), p.cron).toBeNull();
  });

  it("rejects junk, seconds fields and schedules more often than every 5 minutes", () => {
    expect(validateCron("a b c d e")).toMatch(/invalid/i);
    expect(validateCron("0 0 9 * * *")).toMatch(/5 câmpuri/);
    expect(validateCron("* * * * *")).toMatch(/5 minute/);
    expect(validateCron("*/2 * * * *")).toMatch(/5 minute/);
  });
});

describe("describeCron", () => {
  it("names presets in Romanian and falls back to the expression", () => {
    expect(describeCron("0 9 * * *")).toBe("Zilnic la 09:00");
    expect(describeCron("7 7 7 7 *")).toBe("Cron: 7 7 7 7 *");
  });
});
