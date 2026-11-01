import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { expireTemporaryAdmins, updateMemberForContext } from "@/features/onboarding/server/members";
import { bookAppointmentForContext, listProviders } from "@/features/schedule/server/appointments";
import { listSlots } from "@/features/schedule/server/slots";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// 7.12 (#178) on a real database: suspension, temporary admin grants and the
// last-admin rule in one transaction; a suspended physician takes no new bookings.

const notOwner = () => false;

async function cabinet() {
  const s = randomUUID().slice(0, 12);
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_ms_${s}`, name: "Cabinet MS", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const add = async (key: string, v: Partial<typeof members.$inferInsert>) =>
    (
      await db1
        .insert(members)
        .values({ practiceId: p.id, clerkUserId: `u_${s}_${key}`, displayName: key, role: "none", ...v })
        .returning({ id: members.id })
    )[0];
  const owner = await add("owner", { isAdmin: true, role: "physician", specialty: "cardiologie" });
  const doctor = await add("doctor", { role: "physician", specialty: "cardiologie" });
  const helper = await add("helper", { role: "assistant" });
  const ctx: PracticeContext = { practiceId: p.id, memberId: owner.id, isAdmin: true, clinicalRole: "physician" };
  return { practiceId: p.id, owner, doctor, helper, ctx };
}

const row = async (id: string) => (await db1.select().from(members).where(eq(members.id, id)))[0];

describe("member status and admin grants (live DB)", () => {
  it("suspends a colleague, wipes their admin grant, and asks Clerk to sign them out", async () => {
    const { ctx, helper } = await cabinet();
    await db1.update(members).set({ isAdmin: true }).where(eq(members.id, helper.id));
    const r = await updateMemberForContext(ctx, { memberId: helper.id, change: { status: "suspended" } }, { isOwner: notOwner });
    expect(r).toMatchObject({ ok: true, effects: { revokeSessions: true, clerkRole: "org:member" } });
    const after = await row(helper.id);
    expect(after.status).toBe("suspended");
    expect(after.suspendedAt).toBeInstanceOf(Date);
    expect(after.isAdmin).toBe(false);

    const back = await updateMemberForContext(ctx, { memberId: helper.id, change: { status: "active" } }, { isOwner: notOwner });
    expect(back).toMatchObject({ ok: true, effects: { revokeSessions: false } });
    expect((await row(helper.id)).status).toBe("active");
    expect((await row(helper.id)).suspendedAt).toBeNull();
  });

  it("refuses to suspend the titular or oneself", async () => {
    const { ctx, owner, doctor } = await cabinet();
    const self = await updateMemberForContext(ctx, { memberId: owner.id, change: { status: "suspended" } }, { isOwner: notOwner });
    expect(self).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    const titular = await updateMemberForContext(
      ctx,
      { memberId: doctor.id, change: { status: "suspended" } },
      { isOwner: (m) => m.clerkUserId.endsWith("_doctor") },
    );
    expect(titular).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect((await row(doctor.id)).status).toBe("active");
  });

  it("grants admin until a date; the last permanent admin cannot become temporary", async () => {
    const { ctx, owner, helper } = await cabinet();
    const until = new Date(Date.now() + 3 * 86_400_000);
    const r = await updateMemberForContext(
      ctx,
      { memberId: helper.id, change: { admin: { isAdmin: true, until } } },
      { isOwner: notOwner },
    );
    expect(r).toMatchObject({ ok: true, effects: { clerkRole: "org:admin" } });
    expect((await row(helper.id)).adminUntil?.getTime()).toBe(until.getTime());

    const lastPermanent = await updateMemberForContext(
      ctx,
      { memberId: owner.id, change: { admin: { isAdmin: true, until } } },
      { isOwner: notOwner },
    );
    expect(lastPermanent).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("the nightly job ends lapsed grants and mirrors them to Clerk, leaving permanent admins", async () => {
    const { owner, helper } = await cabinet();
    await db1
      .update(members)
      .set({ isAdmin: true, adminUntil: new Date(Date.now() - 60_000) })
      .where(eq(members.id, helper.id));
    const mirrored: string[] = [];
    const r = await expireTemporaryAdmins(new Date(), async (m) => {
      mirrored.push(m.clerkUserId);
    });
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect(mirrored.some((u) => u.endsWith("_helper"))).toBe(true);
    expect(await row(helper.id)).toMatchObject({ isAdmin: false, adminUntil: null });
    expect((await row(owner.id)).isAdmin).toBe(true);
  });

  it("a suspended physician is offered for no new booking, and a direct booking is refused", async () => {
    const { practiceId, ctx, doctor } = await cabinet();
    for (let weekday = 0; weekday < 7; weekday++) {
      await db1.insert(memberAvailability).values({ practiceId, memberId: doctor.id, weekday, startTime: "08:00", endTime: "18:00" });
    }
    const [vt] = await db1
      .insert(visitTypes)
      .values({ practiceId, name: "Control", specialty: "cardiologie", durationMin: 30 })
      .returning({ id: visitTypes.id });
    const window = { from: new Date(), to: new Date(Date.now() + 7 * 86_400_000) };

    const before = await listSlots({ practiceId, visitTypeId: vt.id, ...window, physicianId: doctor.id });
    expect(before.length).toBeGreaterThan(0);

    await updateMemberForContext(ctx, { memberId: doctor.id, change: { status: "suspended" } }, { isOwner: notOwner });

    expect(await listSlots({ practiceId, visitTypeId: vt.id, ...window, physicianId: doctor.id })).toEqual([]);
    expect((await listProviders({ practiceId })).map((p) => p.physicianId)).not.toContain(doctor.id);
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId: vt.id,
      physicianId: doctor.id,
      startsAt: before[0].startsAt,
      patient: { name: "Ana Suspendat", phone: "+40712345678", whenUnsure: "create" },
      channel: "staff",
    });
    expect(booked).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });
});
