import { describe, expect, it } from "vitest";

import { summarizeMedicinesFreshness } from "@/features/medicines/freshness";
import type { SourceStatus } from "@/features/medicines/server/anomalies";

const S = (lastSuccessAt: Date | null): SourceStatus => ({
  source: "anmdmr",
  lastRunAt: lastSuccessAt,
  lastOutcome: lastSuccessAt ? "applied" : null,
  lastSuccessAt,
  rowsIn: 0,
});
const NOW = new Date("2026-07-16T12:00:00Z");

describe("summarizeMedicinesFreshness", () => {
  it("uses the most-recent successful sync across sources", () => {
    const r = summarizeMedicinesFreshness(
      [S(new Date("2026-07-13T12:00:00Z")), S(new Date("2026-06-01T12:00:00Z"))],
      NOW,
    );
    expect(r.daysAgo).toBe(3);
    expect(r.stale).toBe(false);
  });
  it("is stale past 14 days", () => {
    const r = summarizeMedicinesFreshness([S(new Date("2026-06-20T12:00:00Z"))], NOW);
    expect(r.stale).toBe(true);
  });
  it("never-synced is stale with null date", () => {
    const r = summarizeMedicinesFreshness([S(null), S(null)], NOW);
    expect(r).toEqual({ lastSyncAt: null, daysAgo: null, stale: true });
  });
});
