import { describe, expect, it } from "vitest";

import { formatDatesRo, todayBucharest, validDemoDates } from "@/features/platform/demoSchema";

// Preferred demo days (tier1.demo_requests.preferred_dates): the server
// re-checks what the calendar allows.

const TODAY = "2026-10-21"; // a Wednesday

describe("validDemoDates", () => {
  it("accepts 1 to 5 weekdays from today on", () => {
    expect(validDemoDates(["2026-10-21"], TODAY)).toBe(true);
    expect(validDemoDates(["2026-10-22", "2026-10-23", "2026-10-26", "2026-10-27", "2026-10-28"], TODAY)).toBe(true);
  });

  it("rejects none, more than 5, duplicates, weekends, past days and junk", () => {
    expect(validDemoDates([], TODAY)).toBe(false);
    expect(validDemoDates(["2026-10-22", "2026-10-23", "2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29"], TODAY)).toBe(false);
    expect(validDemoDates(["2026-10-22", "2026-10-22"], TODAY)).toBe(false);
    expect(validDemoDates(["2026-10-24"], TODAY)).toBe(false); // Saturday
    expect(validDemoDates(["2026-10-20"], TODAY)).toBe(false); // yesterday
    expect(validDemoDates(["2026-02-30"], TODAY)).toBe(false);
    expect(validDemoDates(["marți după 14"], TODAY)).toBe(false);
  });
});

describe("todayBucharest / formatDatesRo", () => {
  it("uses the Bucharest calendar day", () => {
    expect(todayBucharest(new Date("2026-10-21T22:30:00Z"))).toBe("2026-10-22");
  });

  it("formats sorted Romanian dates", () => {
    expect(formatDatesRo(["2026-10-27", "2026-10-22"])).toBe("22 oct. 2026, 27 oct. 2026");
  });
});
