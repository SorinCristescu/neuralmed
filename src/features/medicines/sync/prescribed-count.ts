import { inArray, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { medicinePrescriptionStats } from "@/lib/db/tier1/schema";

// First day of the current month (UTC), the aggregate's bucket key.
function monthStart(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

// The withdrawn_active_medicine check (brief §4.3, §11) reads ONLY the
// tier1 anonymous aggregate (cim_code × month × count) maintained by the
// prescription-confirm flow. The sync path has NO tier2 access — asserted
// in tests: this module's queries touch no patient identifiers because the
// table it reads contains none.

/** CIMs from the given set prescribed at least once in the last N months. */
export async function prescribedCimsAmong(
  cimCodes: string[],
  sinceMonths = 12,
): Promise<string[]> {
  if (cimCodes.length === 0) return [];
  const rows = await db1
    .select({ cimCode: medicinePrescriptionStats.cimCode })
    .from(medicinePrescriptionStats)
    .where(
      sql`${inArray(medicinePrescriptionStats.cimCode, cimCodes)}
        AND ${medicinePrescriptionStats.month} >= date_trunc('month', now() - make_interval(months => ${sinceMonths}))
        AND ${medicinePrescriptionStats.count} > 0`,
    )
    .groupBy(medicinePrescriptionStats.cimCode);
  return rows.map((r) => r.cimCode);
}

export async function countPrescriptionsForCim(
  cimCode: string,
  sinceMonths = 12,
): Promise<number> {
  const rows = await db1
    .select({ n: sql<number>`coalesce(sum(${medicinePrescriptionStats.count}), 0)::int` })
    .from(medicinePrescriptionStats)
    .where(
      sql`${medicinePrescriptionStats.cimCode} = ${cimCode}
        AND ${medicinePrescriptionStats.month} >= date_trunc('month', now() - make_interval(months => ${sinceMonths}))`,
    );
  return rows[0]?.n ?? 0;
}

/** Called by the prescription-confirm flow (Phase E): bump this month's counters. */
export async function recordPrescribedCims(cimCodes: string[]): Promise<void> {
  if (cimCodes.length === 0) return;
  // A note carries a handful of drug lines — group counts in JS, one upsert
  // per distinct CIM. (No unnest: drizzle's sql template expands an array to
  // a param list, not a Postgres array.)
  const counts = new Map<string, number>();
  for (const c of cimCodes) counts.set(c, (counts.get(c) ?? 0) + 1);
  const month = monthStart();
  await db1
    .insert(medicinePrescriptionStats)
    .values([...counts].map(([cimCode, count]) => ({ cimCode, month, count })))
    .onConflictDoUpdate({
      target: [medicinePrescriptionStats.cimCode, medicinePrescriptionStats.month],
      set: {
        count: sql`${medicinePrescriptionStats.count} + excluded.count`,
      },
    });
}
