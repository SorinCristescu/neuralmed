import { describe, expect, it } from "vitest";

import { calendarBlock } from "@/features/reception/calendarBlock";

describe("calendarBlock", () => {
  it("names today, tomorrow and the right weekday for every date", () => {
    // Wednesday, 21 October 2026, 23:30 in Bucharest (20:30 UTC).
    const block = calendarBlock(new Date("2026-10-21T20:30:00Z"));
    expect(block).toContain("- azi: miercuri, 21 octombrie 2026 (2026-10-21)");
    expect(block).toContain("- mâine: joi, 22 octombrie 2026 (2026-10-22)");
    expect(block).toContain("- poimâine: vineri, 23 octombrie 2026 (2026-10-23)");
    expect(block).toContain("- marți, 27 octombrie 2026 (2026-10-27)");
  });

  it("uses the Bucharest day just after midnight UTC+3, and survives the DST change", () => {
    // 00:30 on Thursday 22 Oct in Bucharest is still 21:30 UTC on the 21st.
    expect(calendarBlock(new Date("2026-10-21T21:30:00Z"))).toContain("- azi: joi, 22 octombrie 2026 (2026-10-22)");
    // Clocks go back on Sunday 25 October 2026: every day still appears once.
    const block = calendarBlock(new Date("2026-10-24T10:00:00Z"));
    expect(block).toContain("duminică, 25 octombrie 2026 (2026-10-25)");
    expect(block).toContain("luni, 26 octombrie 2026 (2026-10-26)");
    expect(block.match(/\(2026-10-\d\d\)|\(2026-11-\d\d\)/g)).toHaveLength(14);
  });
});
