import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";

import { receptionPhoneE164 } from "@/features/reception/phone";
import { demoOwnerActive } from "@/lib/demo/cabinet";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Demo deployment only (docs/plans/demo-receptie-vocala.md). Every demo
// cabinet shares ONE Twilio number, so the dialled number (`To`) says nothing
// about which cabinet was meant. The caller's own phone (`From`) does: each
// demo cabinet stores the phone its owner calls from.

export type DemoCallerCandidate = { practiceId: string; ownerKey: string | null };

/**
 * The first candidate whose owner may still use the demo. Candidates come
 * newest phone first; retired cabinets and owners whose access ended are
 * skipped so a call never lands in a cabinet nobody can open any more.
 */
export async function pickDemoCabinet(
  candidates: DemoCallerCandidate[],
  ownerActive: (ownerKey: string) => Promise<boolean>,
): Promise<string | null> {
  for (const c of candidates) {
    if (!c.ownerKey || c.ownerKey.startsWith("retired:")) continue;
    if (await ownerActive(c.ownerKey)) return c.practiceId;
  }
  return null;
}

/** The demo cabinet whose owner calls from `from`, or null. */
export async function resolveDemoCabinetByCaller(from: string): Promise<string | null> {
  // Hidden numbers ("anonymous", empty) and non-RO numbers normalise to null.
  const phone = receptionPhoneE164(from);
  if (!phone) return null;
  const rows = await db1
    .select({ practiceId: practices.id, ownerKey: practices.demoOwner })
    .from(practices)
    .where(and(eq(practices.demoCallerPhone, phone), sql`${practices.demoOwner} not like 'retired:%'`))
    .orderBy(desc(practices.demoCallerPhoneAt))
    .limit(5);
  return pickDemoCabinet(rows, demoOwnerActive);
}
