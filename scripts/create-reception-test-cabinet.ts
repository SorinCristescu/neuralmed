// Creates (or finds) the dedicated "Cabinet Test Recepție" used by
// Platform → Configurare recepție (docs/plans/receptie-ai-v2.md §11).
//
// Idempotent: keyed on clerk_org_id = "test:reception". No Clerk org, no
// cabinet_telephony row (so no real call routes here and no WhatsApp leaves),
// settings.receptionTest = true (so billing, reports and the clients list skip
// it). Two physicians, Monday–Friday 09:00–17:00, three visit types.
//
// Run:
//   node --env-file=.env.local --import tsx scripts/create-reception-test-cabinet.ts
// then set RECEPTION_TEST_PRACTICE_ID to the printed id.

import { and, eq } from "drizzle-orm";

import { RECEPTION_TEST_ORG_ID } from "@/features/reception-lab/testCabinet";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

const DOCTORS = [
  { key: "test_reception_dr_ionescu", name: "Dr. Ana Ionescu", specialty: "cardiologie" },
  { key: "test_reception_dr_marin", name: "Dr. Mihai Marin", specialty: "medicină de familie" },
];
const VISIT_TYPES = [
  { name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30 },
  { name: "Control cardiologie", specialty: "cardiologie", durationMin: 20 },
  { name: "Consultație medicină de familie", specialty: "medicină de familie", durationMin: 20 },
];

async function main() {
  let [practice] = await db1
    .select({ id: practices.id })
    .from(practices)
    .where(eq(practices.clerkOrgId, RECEPTION_TEST_ORG_ID))
    .limit(1);
  if (!practice) {
    [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: RECEPTION_TEST_ORG_ID,
        name: "Cabinet Test Recepție",
        specialty: "cardiologie",
        subscriptionTier: "premium",
        billingStatus: "active",
        onboardingState: "active",
        settings: { receptionTest: true },
        addressLine: "Str. Testului 1",
        city: "București",
        county: "București",
      })
      .returning({ id: practices.id });
    console.log("created practice", practice.id);
  } else {
    console.log("found practice", practice.id);
  }
  const practiceId = practice.id;

  for (const d of DOCTORS) {
    let [m] = await db1
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.practiceId, practiceId), eq(members.clerkUserId, d.key)))
      .limit(1);
    if (!m) {
      [m] = await db1
        .insert(members)
        .values({ practiceId, clerkUserId: d.key, role: "physician", displayName: d.name, specialty: d.specialty })
        .returning({ id: members.id });
      for (let weekday = 0; weekday < 5; weekday++) {
        await db1.insert(memberAvailability).values({
          practiceId,
          memberId: m.id,
          weekday,
          startTime: "09:00",
          endTime: "17:00",
        });
      }
      console.log("added", d.name);
    }
  }

  for (const v of VISIT_TYPES) {
    const [existing] = await db1
      .select({ id: visitTypes.id })
      .from(visitTypes)
      .where(and(eq(visitTypes.practiceId, practiceId), eq(visitTypes.name, v.name)))
      .limit(1);
    if (!existing) {
      await db1.insert(visitTypes).values({ practiceId, ...v });
      console.log("added visit type", v.name);
    }
  }

  console.log(`\nRECEPTION_TEST_PRACTICE_ID=${practiceId}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
