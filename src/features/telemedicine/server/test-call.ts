import "server-only";

import { and, eq } from "drizzle-orm";

import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// The test call (#253, Q-A7): once per doctor, with a simulated patient,
// before the portal offers them for Teleconsultații. It proves the doctor's
// camera and microphone work in the browser they will use; passing it sets
// members.teleconsult_test_passed_at, which canOfferTeleconsults requires.

export type TestCallStatus = {
  practiceEnabled: boolean;
  /** Picked by the Admin for Teleconsultații (Organizație › Telemedicină). */
  picked: boolean;
  passedAt: string | null;
};

export async function testCallStatus(ctx: PracticeContext): Promise<TestCallStatus> {
  const [row] = await db1
    .select({
      practiceEnabled: practices.telemedicineEnabled,
      picked: members.teleconsultEnabled,
      passedAt: members.teleconsultTestPassedAt,
    })
    .from(members)
    .innerJoin(practices, eq(practices.id, members.practiceId))
    .where(and(eq(members.id, ctx.memberId), eq(members.practiceId, ctx.practiceId)));
  return {
    practiceEnabled: row?.practiceEnabled ?? false,
    picked: row?.picked ?? false,
    passedAt: row?.passedAt?.toISOString() ?? null,
  };
}

export async function passTestCall(ctx: PracticeContext): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!telemedicineEnabled() || !isPhysician(ctx)) return { ok: false, message: "Apelul de test e pentru medici." };
  const status = await testCallStatus(ctx);
  if (!status.practiceEnabled) return { ok: false, message: "Telemedicina nu e pornită în cabinet." };
  await db1
    .update(members)
    .set({ teleconsultTestPassedAt: new Date() })
    .where(and(eq(members.id, ctx.memberId), eq(members.practiceId, ctx.practiceId)));
  return { ok: true };
}
