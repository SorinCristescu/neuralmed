import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db1 } from "@/lib/db/tier1/client";
import {
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { listSlots, type Slot } from "@/features/schedule/server/slots";

// TASK-046 (FR-018, CI-blocking against the live DB): the per-physician slot
// engine and the DB-level double-booking guard. Appointments are tier1
// (non-PHI), so this drives the real db1 path and the GiST exclusion
// constraint from 0015.

async function seedClinic() {
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_sched_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Programări",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const practiceId = practice.id;

  const mk = async (name: string, specialty: string) => {
    const [m] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: name,
        specialty,
      })
      .returning({ id: members.id });
    return m.id;
  };
  // Two cardiologists (eligible) + one dermatologist (must NOT appear).
  const drA = await mk("Dr. Alina Cardio", "cardiologie");
  const drB = await mk("Dr. Bogdan Cardio", "cardiologie");
  const drDerm = await mk("Dr. Dermato", "dermatologie");

  const [vt] = await db1
    .insert(visitTypes)
    .values({
      practiceId,
      name: "Consultație cardiologie",
      specialty: "cardiologie",
      durationMin: 30,
    })
    .returning({ id: visitTypes.id });

  // Every weekday 09:00–17:00 for all three, so slots exist in any future
  // window regardless of when the suite runs.
  for (const memberId of [drA, drB, drDerm]) {
    for (let weekday = 0; weekday < 7; weekday++) {
      await db1.insert(memberAvailability).values({
        practiceId,
        memberId,
        weekday,
        startTime: "09:00",
        endTime: "17:00",
      });
    }
  }

  return { practiceId, drA, drB, drDerm, visitTypeId: vt.id };
}

// Drizzle wraps the DB error as "Failed query: …"; the exclusion-constraint
// message lives on the .cause chain.
function causeText(err: unknown): string {
  let out = "";
  let e: unknown = err;
  while (e) {
    out += " " + (e instanceof Error ? e.message : String(e));
    e = e instanceof Error ? e.cause : undefined;
  }
  return out;
}

function bookRaw(
  practiceId: string,
  physicianId: string,
  visitTypeId: string,
  slot: Slot,
) {
  return db1.execute(sql`
    insert into tier1.appointments
      (practice_id, physician_id, visit_type_id, patient_ref, starts_at, ends_at, channel)
    values
      (${practiceId}, ${physicianId}, ${visitTypeId}, ${randomUUID()},
       ${slot.startsAt}, ${slot.endsAt}, 'staff')
  `);
}

const TOMORROW = new Date(Date.now() + 24 * 3600_000);
const IN_FOUR_DAYS = new Date(Date.now() + 4 * 24 * 3600_000);

describe("schedule slot engine + double-booking guard", () => {
  it("aggregates every eligible physician; each slot carries its physician", async () => {
    const { practiceId, drA, drB, drDerm, visitTypeId } = await seedClinic();
    const slots = await listSlots({
      practiceId,
      visitTypeId,
      from: TOMORROW,
      to: IN_FOUR_DAYS,
    });
    expect(slots.length).toBeGreaterThan(0);
    const docs = new Set(slots.map((s) => s.physicianId));
    expect(docs.has(drA)).toBe(true);
    expect(docs.has(drB)).toBe(true);
    // The dermatologist is not eligible for a cardiology visit type.
    expect(docs.has(drDerm)).toBe(false);
    // Slots are ordered and each is a full duration.
    for (const s of slots) {
      expect(new Date(s.endsAt).getTime() - new Date(s.startsAt).getTime()).toBe(
        30 * 60_000,
      );
    }
  });

  it("narrows to a single physician when physicianId is given", async () => {
    const { practiceId, drA, visitTypeId } = await seedClinic();
    const slots = await listSlots({
      practiceId,
      visitTypeId,
      from: TOMORROW,
      to: IN_FOUR_DAYS,
      physicianId: drA,
    });
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((s) => s.physicianId === drA)).toBe(true);
  });

  it("concurrent booking of the same slot: exactly one wins (FR-018)", async () => {
    const { practiceId, drA, drB, visitTypeId } = await seedClinic();
    const [slot] = await listSlots({
      practiceId,
      visitTypeId,
      from: TOMORROW,
      to: IN_FOUR_DAYS,
      physicianId: drA,
    });
    expect(slot).toBeTruthy();

    const results = await Promise.allSettled([
      bookRaw(practiceId, drA, visitTypeId, slot),
      bookRaw(practiceId, drA, visitTypeId, slot),
    ]);
    const won = results.filter((r) => r.status === "fulfilled").length;
    const lost = results.filter((r) => r.status === "rejected");
    expect(won).toBe(1);
    expect(lost).toHaveLength(1);
    // The loser is refused by the exclusion constraint, not some other error.
    // The drizzle wrapper says "Failed query: …"; the real PG message is on
    // the .cause chain.
    expect(causeText((lost[0] as PromiseRejectedResult).reason)).toMatch(
      /appointments_no_double_booking|exclusion constraint|conflicting key/i,
    );

    // The booked slot is now gone from drA's availability…
    const after = await listSlots({
      practiceId,
      visitTypeId,
      from: TOMORROW,
      to: IN_FOUR_DAYS,
      physicianId: drA,
    });
    expect(after.some((s) => s.startsAt === slot.startsAt)).toBe(false);

    // …but a DIFFERENT physician CAN hold the very same instant — the guard is
    // per-physician (physician_id WITH =), not a global time lock. This would
    // fail if that key were dropped from the exclusion constraint.
    await expect(
      bookRaw(practiceId, drB, visitTypeId, slot),
    ).resolves.toBeDefined();
  });

  it("a cancelled appointment frees its slot again", async () => {
    const { practiceId, drA, visitTypeId } = await seedClinic();
    const [slot] = await listSlots({
      practiceId,
      visitTypeId,
      from: TOMORROW,
      to: IN_FOUR_DAYS,
      physicianId: drA,
    });
    await bookRaw(practiceId, drA, visitTypeId, slot);
    await db1.execute(sql`
      update tier1.appointments set status = 'cancelled'
      where physician_id = ${drA} and starts_at = ${slot.startsAt}
    `);
    const after = await listSlots({
      practiceId,
      visitTypeId,
      from: TOMORROW,
      to: IN_FOUR_DAYS,
      physicianId: drA,
    });
    expect(after.some((s) => s.startsAt === slot.startsAt)).toBe(true);
    // And a second live booking on the freed slot is allowed.
    await expect(bookRaw(practiceId, drA, visitTypeId, slot)).resolves.toBeDefined();
  });

  it("throws on an invalid date range instead of returning []", async () => {
    await expect(
      listSlots({
        practiceId: randomUUID(),
        visitTypeId: randomUUID(),
        from: "not-a-date",
        to: IN_FOUR_DAYS,
      }),
    ).rejects.toThrow(/valid dates/i);
  });

  it("a past `from` is clamped to now(), not rejected as too-large a window", async () => {
    const { practiceId, drA, visitTypeId } = await seedClinic();
    // from 90 days ago would be a >62-day raw span, but the effective
    // (now()..to) window is only a few days — must NOT throw.
    const slots = await listSlots({
      practiceId,
      visitTypeId,
      from: new Date(Date.now() - 90 * 24 * 3600_000),
      to: IN_FOUR_DAYS,
      physicianId: drA,
    });
    expect(slots.length).toBeGreaterThan(0);
    // No slot is in the past.
    expect(slots.every((s) => new Date(s.startsAt).getTime() >= Date.now())).toBe(
      true,
    );
  });

  it("subtracts time off from the grid", async () => {
    const { practiceId, drA, visitTypeId } = await seedClinic();
    const [slot] = await listSlots({
      practiceId,
      visitTypeId,
      from: TOMORROW,
      to: IN_FOUR_DAYS,
      physicianId: drA,
    });
    await db1.execute(sql`
      insert into tier1.member_time_off (practice_id, member_id, starts_at, ends_at, reason)
      values (${practiceId}, ${drA}, ${slot.startsAt}, ${slot.endsAt}, 'test')
    `);
    const after = await listSlots({
      practiceId,
      visitTypeId,
      from: TOMORROW,
      to: IN_FOUR_DAYS,
      physicianId: drA,
    });
    expect(after.some((s) => s.startsAt === slot.startsAt)).toBe(false);
  });
});
