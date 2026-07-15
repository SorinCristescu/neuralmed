import "server-only";

import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { practiceFormulary } from "@/lib/db/tier1/schema";

// Per-practice formulary (brief §7.4): the practice owns its shortlist,
// seeded (specialty hint) not dictated, self-improving from prescribing
// (use_count) and curatable (pin/unpin). Ranking is applied ONLY as ORDER BY
// in search (§2.8) — the full nomenclator is always reachable.

// Record a confirmed prescription against the formulary — bumps use_count for
// the (practice, physician) row, creating it on first use. Called from the
// confirm flow. Practice-wide effect is derived at read time (both scopes
// contribute to ranking), so we only ever write the physician-scoped row.
export async function bumpFormularyUse(
  practiceId: string,
  physicianId: string,
  cimCodes: string[],
): Promise<void> {
  const distinct = [...new Set(cimCodes)].filter(Boolean);
  if (distinct.length === 0) return;
  const now = new Date();
  await db1
    .insert(practiceFormulary)
    .values(
      distinct.map((cimCode) => ({
        practiceId,
        cimCode,
        physicianId,
        useCount: 1,
        lastUsedAt: now,
      })),
    )
    .onConflictDoUpdate({
      // Personal-scope partial unique index (physician_id IS NOT NULL).
      target: [
        practiceFormulary.practiceId,
        practiceFormulary.cimCode,
        practiceFormulary.physicianId,
      ],
      targetWhere: sql`${practiceFormulary.physicianId} IS NOT NULL`,
      set: {
        useCount: sql`${practiceFormulary.useCount} + 1`,
        lastUsedAt: now,
      },
    });
}

export async function setPinned(
  practiceId: string,
  physicianId: string | null,
  cimCode: string,
  pinned: boolean,
): Promise<void> {
  const scopeMatch = physicianId
    ? sql`${practiceFormulary.physicianId} = ${physicianId}`
    : sql`${practiceFormulary.physicianId} IS NULL`;
  const existing = await db1
    .select({ id: practiceFormulary.id })
    .from(practiceFormulary)
    .where(
      sql`${practiceFormulary.practiceId} = ${practiceId}
        AND ${practiceFormulary.cimCode} = ${cimCode} AND ${scopeMatch}`,
    )
    .limit(1);
  if (existing.length > 0) {
    await db1
      .update(practiceFormulary)
      .set({ pinned })
      .where(sql`${practiceFormulary.id} = ${existing[0].id}`);
  } else {
    await db1.insert(practiceFormulary).values({
      practiceId,
      cimCode,
      physicianId,
      pinned,
    });
  }
}
