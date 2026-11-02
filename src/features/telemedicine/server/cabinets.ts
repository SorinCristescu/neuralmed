import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { realPracticeIdsSql } from "@/features/platform/realPractices";
import { isDemo } from "@/lib/demo/mode";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Platformă › Teleconsultații › Cabinete (#250): the cabinets whose admin
// turned Telemedicina on (Q-A1: no approval, the Platform only sees), with
// the doctors picked and the ones ready (test call passed).

export type TelemedicineCabinet = {
  practiceId: string;
  name: string;
  enabledAt: string | null; // ISO
  /** The admin who turned it on, by their name in the cabinet. */
  enabledByName: string | null;
  doctorsPicked: number;
  doctorsReady: number;
};

export async function listTelemedicineCabinets(): Promise<TelemedicineCabinet[]> {
  const rows = await db1
    .select({
      practiceId: practices.id,
      name: practices.name,
      enabledAt: practices.telemedicineEnabledAt,
      enabledBy: practices.telemedicineEnabledBy,
      doctorsPicked: sql<number>`(
        select count(*)::int from tier1.members m
        where m.practice_id = "practices"."id" and m.teleconsult_enabled and m.status = 'active'
      )`,
      doctorsReady: sql<number>`(
        select count(*)::int from tier1.members m
        where m.practice_id = "practices"."id" and m.teleconsult_enabled and m.status = 'active'
          and m.teleconsult_test_passed_at is not null
      )`,
    })
    .from(practices)
    .where(
      and(
        eq(practices.telemedicineEnabled, true),
        // The isolation suites' fixture cabinets never show in production.
        isDemo() ? undefined : sql`${practices.id} in ${realPracticeIdsSql}`,
      ),
    )
    .orderBy(desc(practices.telemedicineEnabledAt));

  const enablers = rows.filter((r) => r.enabledBy);
  const names = enablers.length
    ? await db1
        .select({ practiceId: members.practiceId, clerkUserId: members.clerkUserId, name: members.displayName })
        .from(members)
        .where(
          and(
            inArray(members.practiceId, enablers.map((r) => r.practiceId)),
            inArray(members.clerkUserId, enablers.map((r) => r.enabledBy!)),
          ),
        )
    : [];

  return rows.map((r) => ({
    practiceId: r.practiceId,
    name: r.name,
    enabledAt: r.enabledAt?.toISOString() ?? null,
    enabledByName: names.find((n) => n.practiceId === r.practiceId && n.clerkUserId === r.enabledBy)?.name ?? null,
    doctorsPicked: r.doctorsPicked,
    doctorsReady: r.doctorsReady,
  }));
}
