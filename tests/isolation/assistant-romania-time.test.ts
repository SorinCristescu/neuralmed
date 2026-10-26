import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { getSchedule } from "@/features/assistant/server/tools.read";
import { proposeBooking, proposeCancellation } from "@/features/assistant/server/tools.write";
import { addAppDays, appDayKey } from "@/lib/datetime";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #98 (spec #67, 3.3): the assistant's days and hours are Romania's,
// whatever the server's clock (UTC on Vercel) and whatever offset the model
// writes. An appointment at 00:30 in Bucharest belongs to that day, not the
// one before; "10:00" proposed on a winter day with a summer offset is 10:00.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_rt_${suffix}`, name: "Cabinet RT", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Ora",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: practice.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };
  const patientId = randomUUID();
  await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Radu Noapte RT', '+40722111222', ${practice.id})
    `);
  });
  const book = async (startsAt: Date) => {
    const [a] = await db1
      .insert(appointments)
      .values({
        practiceId: practice.id,
        physicianId: doc.id,
        visitTypeId: vt.id,
        patientRef: patientId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 1_800_000),
        status: "booked",
        channel: "staff",
      })
      .returning({ id: appointments.id });
    return a.id;
  };
  return { ctx, book };
}

/** A winter day well ahead, so the tests hold whenever the suite runs. */
const DAY = "2027-01-15";

describe("assistant on Romania's time (#98)", () => {
  it("puts an appointment at 00:30 in Bucharest on that day, not the one before", async () => {
    const s = await seed();
    // 00:30 on 15 Jan 2027 in Bucharest (+02:00) is 22:30 UTC the day before.
    const id = await s.book(new Date("2027-01-14T22:30:00Z"));
    const that = await getSchedule(s.ctx, { fromIso: DAY });
    const before = await getSchedule(s.ctx, { fromIso: addAppDays(DAY, -1) });
    expect(that.items.map((i) => i.appointmentId)).toContain(id);
    expect(before.items.map((i) => i.appointmentId)).not.toContain(id);
  });

  it("ends the day at Bucharest midnight: 23:45 is in, 00:15 the next day is out", async () => {
    const s = await seed();
    const late = await s.book(new Date("2027-01-15T21:45:00Z")); // 23:45 on the 15th
    const next = await s.book(new Date("2027-01-15T22:15:00Z")); // 00:15 on the 16th
    const ids = (await getSchedule(s.ctx, { fromIso: DAY })).items.map((i) => i.appointmentId);
    expect(ids).toContain(late);
    expect(ids).not.toContain(next);
  });

  it("proposes the hour the doctor said, whatever offset the model writes", async () => {
    const s = await seed();
    // Booked with the doctor already, so the patient is theirs (#96's rule).
    await s.book(new Date("2027-01-10T08:00:00Z"));
    const r = await proposeBooking(s.ctx, { patientName: "Radu Noapte", startsAtIso: `${DAY}T10:00:00+03:00` });
    expect(r).toMatchObject({ ok: true });
    if (!r.ok || r.proposal.kind !== "booking") return;
    // 10:00 in Bucharest in January is 08:00 UTC.
    expect(r.proposal.startsAtIso).toBe(`${DAY}T08:00:00.000Z`);
    expect(r.proposal.summary).toContain("10:00");
  });

  it("finds the appointment on the day the doctor named, by Romania's day", async () => {
    const s = await seed();
    await s.book(new Date("2027-01-14T22:30:00Z")); // 00:30 on the 15th
    const r = await proposeCancellation(s.ctx, { patientName: "Radu Noapte", currentDateIso: DAY });
    expect(r).toMatchObject({ ok: true, proposal: { kind: "cancellation" } });
    expect(appDayKey(new Date("2027-01-14T22:30:00Z"))).toBe(DAY);
  });
});
