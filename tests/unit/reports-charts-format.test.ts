import { describe, expect, it } from "vitest";

import { fillGaps, tickLabel } from "@/components/features/reports/charts/format";

// The chart helpers every /reports card relies on: gaps become zeros on the
// right grain (so areas don't bridge empty days), ticks read in Romanian.
describe("fillGaps", () => {
  it("fills missing days with zeros, keeps existing points", () => {
    const out = fillGaps(
      [{ date: "2026-08-02", n: 3 }],
      "day",
      "2026-08-01T00:00:00Z",
      "2026-08-03T12:00:00Z",
      { n: 0 },
    );
    expect(out.map((p) => [p.date, p.n])).toEqual([
      ["2026-08-01", 0],
      ["2026-08-02", 3],
      ["2026-08-03", 0],
    ]);
  });
  it("aligns weeks to Monday and months to the 1st", () => {
    const w = fillGaps<{ date: string; n: number }>([], "week", "2026-08-20T00:00:00Z", "2026-08-26T00:00:00Z", { n: 0 });
    expect(w[0].date).toBe("2026-08-17");
    const m = fillGaps<{ date: string; n: number }>([], "month", "2026-06-15T00:00:00Z", "2026-08-01T00:00:00Z", { n: 0 });
    expect(m.map((p) => p.date)).toEqual(["2026-06-01", "2026-07-01", "2026-08-01"]);
  });
});

describe("tickLabel", () => {
  it("formats by grain", () => {
    expect(tickLabel("2026-08-05", "day")).toBe("5 aug");
    expect(tickLabel("2026-08-01", "month")).toBe("aug 26");
  });
});
