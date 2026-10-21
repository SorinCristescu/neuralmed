import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { openScreen } from "@/features/assistant/server/tools.navigate";
import { findOwnPatient, getPatientSummary } from "@/features/assistant/server/tools.read";
import { proposeCancellation } from "@/features/assistant/server/tools.write";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// "My patient" (live DB): a first-visit patient booked with the doctor is
// theirs before any consultation exists. The assistant finds them, opens
// their record and can propose cancelling their appointment; the clinical
// summary says "no consultation yet". A colleague sees none of it, and a
// booking older than 12 months no longer counts.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_bk_${suffix}`, name: "Cabinet BK", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mkDoc = async (name: string) => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: name, specialty: "cardiologie" })
      .returning({ id: members.id });
    return m.id;
  };
  const docA = await mkDoc("Dr. A");
  const docB = await mkDoc("Dr. B");
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });

  const ctx = (memberId: string): PracticeContext => ({
    practiceId: practice.id,
    memberId,
    isAdmin: false,
    clinicalRole: "physician",
  });

  const firstVisit = randomUUID(); // booked with A tomorrow, never seen
  const lapsed = randomUUID(); // booked with A 13 months ago, never seen
  const cancelled = randomUUID(); // booked with A last month, cancelled
  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${firstVisit}, 'Ana Primavizita BK', ${practice.id}),
             (${lapsed}, 'Ion Expirat BK', ${practice.id}),
             (${cancelled}, 'Dan Anulat BK', ${practice.id})
    `);
  });
  const book = async (patientRef: string, startsAt: Date, status: "booked" | "cancelled") => {
    const [a] = await db1
      .insert(appointments)
      .values({
        practiceId: practice.id,
        physicianId: docA,
        visitTypeId: vt.id,
        patientRef,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 1800_000),
        status,
        channel: "staff",
      })
      .returning({ id: appointments.id });
    return a.id;
  };
  const day = 86_400_000;
  await book(firstVisit, new Date(Date.now() + day), "booked");
  await book(lapsed, new Date(Date.now() - 400 * day), "booked");
  await book(cancelled, new Date(Date.now() - 30 * day), "cancelled");

  return { ctx, docA, docB, firstVisit };
}

describe("assistant: a patient booked with me is my patient", () => {
  it("finds a first-visit patient for the doctor they are booked with, and only for them", async () => {
    const s = await seed();
    const mine = await findOwnPatient(s.ctx(s.docA), "Primavizita");
    expect(mine.candidates).toEqual([
      expect.objectContaining({ id: s.firstVisit, fullName: "Ana Primavizita BK", lastVisit: null }),
    ]);
    expect(mine.candidates[0].nextAppointmentLocal).not.toBeNull();
    expect((await findOwnPatient(s.ctx(s.docB), "Primavizita")).candidates).toEqual([]);
  });

  it("counts a cancelled booking within 12 months, not an older one", async () => {
    const s = await seed();
    expect((await findOwnPatient(s.ctx(s.docA), "Anulat BK")).candidates).toHaveLength(1);
    expect((await findOwnPatient(s.ctx(s.docA), "Expirat BK")).candidates).toEqual([]);
  });

  it("says there is no consultation yet instead of 'not found'", async () => {
    const s = await seed();
    expect(await getPatientSummary(s.ctx(s.docA), { name: "Primavizita" })).toMatchObject({
      kind: "no_visits",
      patientName: "Ana Primavizita BK",
    });
  });

  it("opens their record for the doctor, never for a colleague", async () => {
    const s = await seed();
    expect((await openScreen(s.ctx(s.docA), { screen: "patient", params: { patientId: s.firstVisit } })).kind).toBe("navigate");
    expect((await openScreen(s.ctx(s.docB), { screen: "patient", params: { patientId: s.firstVisit } })).kind).toBe("refused");
  });

  it("can propose cancelling their appointment", async () => {
    const s = await seed();
    const r = await proposeCancellation(s.ctx(s.docA), { patientName: "Primavizita" });
    expect(r).toMatchObject({ ok: true, proposal: { kind: "cancellation" } });
    expect((await proposeCancellation(s.ctx(s.docB), { patientName: "Primavizita" })).ok).toBe(false);
  });
});
