import type { SourceStatus } from "@/features/medicines/server/anomalies";

// Clinician-facing freshness signal (medicines brief §2.6 "stale is visible").
// The most-recent successful sync across sources is "how fresh the DB is";
// older than STALE_DAYS (or never synced) reads as possibly out of date.
const STALE_DAYS = 14;

export type MedicinesFreshness = {
  lastSyncAt: Date | null;
  daysAgo: number | null;
  stale: boolean;
};

export function summarizeMedicinesFreshness(
  status: SourceStatus[],
  now: Date,
): MedicinesFreshness {
  const times = status
    .map((s) => s.lastSuccessAt)
    .filter((d): d is Date => d != null)
    .map((d) => d.getTime());
  if (times.length === 0) return { lastSyncAt: null, daysAgo: null, stale: true };
  const lastMs = Math.max(...times);
  const daysAgo = Math.floor((now.getTime() - lastMs) / 86_400_000);
  return { lastSyncAt: new Date(lastMs), daysAgo, stale: daysAgo > STALE_DAYS };
}
