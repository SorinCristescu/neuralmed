import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { PatientEmail, PatientEmailSender } from "@/features/notifications/server/patient-email";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #72 (spec #65): from the same link as «Confirm prezența / Anulez»
// (/programare/<key>, ticket #71), the Pacient moves the Programare. The page
// shows the free hours of the same Medic, for the same visit type, from the
// existing slot engine (listSlots); the Pacient picks one and confirms. The
// move goes through the move funnel, so the Pacient gets the move e-mail
// (ticket #70). Same key and same deadline as the cancellation: the Cabinet's
// self-service window (24 h by default), measured on the EXISTING Programare.

const { bookAppointmentForContext } = await import("@/features/schedule/server/appointments");
const { mintAppointmentKey } = await import("@/features/schedule/server/action-key");
const { listSlots } = await import("@/features/schedule/server/slots");
const { freeSlotsByKey, moveAppointmentByKey, openAppointmentByKey } = await import(
  "@/features/schedule/server/action-link"
);

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

function collector() {
  const sent: PatientEmail[] = [];
  const send: PatientEmailSender = async (email) => {
    sent.push(email);
    return true;
  };
  return { sent, send, moved: () => sent.filter((e) => e.kind === "appointment_moved") };
}

/** `daysAhead` days out at `hourUtc`:00 UTC (inside 08:00–18:00 Bucharest). */
function at(daysAhead: number, hourUtc = 8, minute = 0): Date {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(hourUtc, minute, 0, 0);
  return d;
}

async function addPhysician(practiceId: string, name = "Dr. Ana Ionescu") {
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: name,
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  // Every day, 08:00–18:00 Bucharest.
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1
      .insert(memberAvailability)
      .values({ practiceId, memberId: doc.id, weekday, startTime: "08:00", endTime: "18:00" });
  }
  return doc.id;
}

async function seedCabinet(settings: Record<string, unknown> = {}) {
  const suffix = randomUUID().slice(0, 12);
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_move_${suffix}`,
      name: "Cabinet Cardio Vita",
      specialty: "cardiologie",
      addressLine: "Str. Lalelelor 4",
      city: "București",
      contactPhone: "+40 21 300 1000",
      settings,
    })
    .returning({ id: practices.id });
  const physicianId = await addPhysician(p.id);
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  const [control] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Control cardiologie", specialty: "cardiologie", durationMin: 60 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: physicianId, isAdmin: false, clinicalRole: "physician" };
  return { practiceId: p.id, physicianId, visitTypeId: vt.id, controlVisitTypeId: control.id, ctx };
}

type Cabinet = Awaited<ReturnType<typeof seedCabinet>>;

/** A Programare booked from the calendar, with an e-mail on the Fișa, and its key. */
async function bookWithKey(
  c: Cabinet,
  startsAt: Date,
  opts: { physicianId?: string; visitTypeId?: string; email?: string } = {},
) {
  const email = opts.email ?? `pacient.${randomUUID().slice(0, 6)}@exemplu.ro`;
  const booked = await bookAppointmentForContext(
    c.ctx,
    {
      visitTypeId: opts.visitTypeId ?? c.visitTypeId,
      physicianId: opts.physicianId ?? c.physicianId,
      startsAt,
      channel: "staff",
      patient: { name: "Ion Popescu", phone: phone(), email },
    },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(booked.error.message);
  const key = await mintAppointmentKey({ practiceId: c.practiceId, appointmentId: booked.appointmentId });
  if (!key) throw new Error("no key");
  return { appointmentId: booked.appointmentId, key, email };
}

async function rowOf(appointmentId: string) {
  const [row] = await db1
    .select({
      status: appointments.status,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      physicianId: appointments.physicianId,
      visitTypeId: appointments.visitTypeId,
    })
    .from(appointments)
    .where(eq(appointments.id, appointmentId));
  return row;
}

const iso = (d: Date) => d.toISOString();

describe("«Mut»: the free hours", () => {
  it("are the same Medic's, for the same visit type, from the slot engine; opening them changes nothing", async () => {
    const c = await seedCabinet();
    await addPhysician(c.practiceId, "Dr. Radu Marin");
    const { appointmentId, key } = await bookWithKey(c, at(5));
    // The Medic is busy at 09:00 on day 6; the other Medic is not.
    await bookWithKey(c, at(6, 9));

    const result = await freeSlotsByKey(key);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const starts = result.slots.map((s) => iso(s.startsAt));
    expect(starts.length).toBeGreaterThan(0);
    // 30-minute slots of the visit type, inside the Medic's hours.
    expect(starts).toContain(iso(at(6, 8)));
    expect(starts).toContain(iso(at(6, 8, 30)));
    expect(starts).toContain(iso(at(6, 9, 30)));
    // Not the hour the Medic is busy, nor the Programare's own hour.
    expect(starts).not.toContain(iso(at(6, 9)));
    expect(starts).not.toContain(iso(at(5)));
    // Only this Medic, never the other one.
    expect(result.slots.every((s) => s.physicianName === "Dr. Ana Ionescu")).toBe(true);
    // Sorted, and none in the past.
    expect([...starts].sort()).toEqual(starts);
    expect(result.slots[0].startsAt.getTime()).toBeGreaterThan(Date.now());

    expect(await rowOf(appointmentId)).toMatchObject({ status: "booked", startsAt: at(5) });
  });
});

describe("«Mut»: the move", () => {
  it("moves the Programare to the hour picked, same Medic and visit type, and the Pacient gets the move e-mail", async () => {
    const c = await seedCabinet();
    const { appointmentId, key, email } = await bookWithKey(c, at(5));
    const mailbox = collector();

    expect(await moveAppointmentByKey(key, iso(at(7, 10)), new Date(), { email: mailbox.send })).toEqual({ ok: true });

    expect(await rowOf(appointmentId)).toMatchObject({
      status: "booked",
      startsAt: at(7, 10),
      physicianId: c.physicianId,
      visitTypeId: c.visitTypeId,
    });
    const moved = mailbox.moved();
    expect(moved).toHaveLength(1);
    expect(moved[0].to).toBe(email);
    expect(moved[0].practiceId).toBe(c.practiceId);
    expect(moved[0].text).toContain("Medic: Dr. Ana Ionescu");
    expect(moved[0].text).toMatch(/Ora veche nu mai este valabilă: .+, ora \d{2}:\d{2}/);
    // The page now shows the new hour, and the old hour is free again.
    const page = await openAppointmentByKey(key);
    if (page.found) expect(page.startsAt.getTime()).toBe(at(7, 10).getTime());
    const free = await freeSlotsByKey(key);
    if (free.ok) expect(free.slots.map((s) => iso(s.startsAt))).toContain(iso(at(5)));
  });
});

describe("«Mut»: only a free hour", () => {
  it("an hour the page does not offer changes nothing and sends nothing", async () => {
    const c = await seedCabinet();
    const { appointmentId, key } = await bookWithKey(c, at(5));
    await bookWithKey(c, at(6, 9)); // the Medic is busy then
    const mailbox = collector();

    for (const wanted of [
      iso(at(6, 9)), // the Medic is busy
      iso(at(6, 8, 10)), // not on the visit type's grid
      iso(at(6, 2)), // outside the Medic's hours
      iso(at(-1)), // in the past
      iso(at(40)), // beyond the hours the page shows
      "nu e o dată",
    ]) {
      expect(await moveAppointmentByKey(key, wanted, new Date(), { email: mailbox.send })).toEqual({
        ok: false,
        reason: "unavailable",
      });
    }

    expect(await rowOf(appointmentId)).toMatchObject({ status: "booked", startsAt: at(5) });
    expect(mailbox.sent).toHaveLength(0);
  });
});

/** `n` hours from now, on the minute. */
function inHours(n: number): Date {
  const d = new Date(Date.now() + n * 3_600_000);
  d.setUTCSeconds(0, 0);
  return d;
}

describe("«Mut»: the Cabinet's deadline, as for «Anulez»", () => {
  it("after it (24 h by default), the page offers no hours, «Mut» changes nothing, and the page sends the Pacient to the phone", async () => {
    const c = await seedCabinet();
    const { appointmentId, key } = await bookWithKey(c, inHours(20));
    const mailbox = collector();

    expect(await openAppointmentByKey(key)).toMatchObject({
      state: "booked",
      canMove: false,
      canCancel: false,
      cancelHours: 24,
      practicePhone: "+40 21 300 1000",
    });
    expect(await freeSlotsByKey(key)).toEqual({ ok: false, reason: "too_late" });
    expect(await moveAppointmentByKey(key, iso(at(7, 10)), new Date(), { email: mailbox.send })).toEqual({
      ok: false,
      reason: "too_late",
    });
    expect(await rowOf(appointmentId)).toMatchObject({ startsAt: inHours(20) });
    expect(mailbox.sent).toHaveLength(0);
  });

  it("before it, the page offers «Mut»", async () => {
    const c = await seedCabinet();
    const { key } = await bookWithKey(c, at(5));
    expect(await openAppointmentByKey(key)).toMatchObject({ canMove: true, canCancel: true });
  });

  it("is the Cabinet's own self-service window when it set one, measured on the existing Programare", async () => {
    const c = await seedCabinet({ minHoursBefore: 2 });
    const soon = await bookWithKey(c, inHours(3));
    expect(await openAppointmentByKey(soon.key)).toMatchObject({ canMove: true, cancelHours: 2 });
    expect(await moveAppointmentByKey(soon.key, iso(at(7, 10)), new Date(), { email: collector().send })).toEqual({
      ok: true,
    });

    const tooSoon = await bookWithKey(c, inHours(1));
    expect(await moveAppointmentByKey(tooSoon.key, iso(at(7, 11)), new Date(), { email: collector().send })).toEqual({
      ok: false,
      reason: "too_late",
    });
    expect(await rowOf(tooSoon.appointmentId)).toMatchObject({ startsAt: inHours(1) });
  });
});

describe("«Mut»: only a live Programare", () => {
  it("a cancelled Programare does not move", async () => {
    const c = await seedCabinet();
    const { appointmentId, key } = await bookWithKey(c, at(5));
    await db1.update(appointments).set({ status: "cancelled" }).where(eq(appointments.id, appointmentId));

    expect(await openAppointmentByKey(key)).toMatchObject({ state: "cancelled", canMove: false });
    expect(await freeSlotsByKey(key)).toEqual({ ok: false, reason: "closed" });
    expect(await moveAppointmentByKey(key, iso(at(7, 10)), new Date(), { email: collector().send })).toEqual({
      ok: false,
      reason: "closed",
    });
    expect(await rowOf(appointmentId)).toMatchObject({ status: "cancelled", startsAt: at(5) });
  });

  it("a confirmed Programare moves, and is to be confirmed again for its new hour", async () => {
    const c = await seedCabinet();
    const { appointmentId, key } = await bookWithKey(c, at(5));
    await db1.update(appointments).set({ status: "confirmed" }).where(eq(appointments.id, appointmentId));

    expect(await moveAppointmentByKey(key, iso(at(7, 10)), new Date(), { email: collector().send })).toEqual({
      ok: true,
    });
    expect(await rowOf(appointmentId)).toMatchObject({ status: "booked", startsAt: at(7, 10) });
    expect(await openAppointmentByKey(key)).toMatchObject({ state: "booked", canConfirm: true });
  });
});

describe("«Mut»: the visit type", () => {
  it("a longer visit type gets its own, longer hours", async () => {
    const c = await seedCabinet();
    const { appointmentId, key } = await bookWithKey(c, at(5), { visitTypeId: c.controlVisitTypeId });

    const result = await freeSlotsByKey(key);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const starts = result.slots.map((s) => iso(s.startsAt));
    // 60-minute grid: on the hour, never at half past.
    expect(starts).toContain(iso(at(6, 8)));
    expect(starts).toContain(iso(at(6, 9)));
    expect(starts).not.toContain(iso(at(6, 8, 30)));

    expect(await moveAppointmentByKey(key, iso(at(6, 9)), new Date(), { email: collector().send })).toEqual({ ok: true });
    expect(await rowOf(appointmentId)).toMatchObject({ startsAt: at(6, 9), visitTypeId: c.controlVisitTypeId });
  });
});

describe("«Mut»: the Programare's own duration", () => {
  it("booked longer than its visit type is now, it is not offered, and cannot move to, a start whose span runs past the Medic's hours or into busy time", async () => {
    const c = await seedCabinet();
    // Booked at 60 minutes; the Cabinet then shortens the visit type to 30.
    const { appointmentId, key } = await bookWithKey(c, at(5), { visitTypeId: c.controlVisitTypeId });
    await db1.update(visitTypes).set({ durationMin: 30 }).where(eq(visitTypes.id, c.controlVisitTypeId));
    await bookWithKey(c, at(6, 9)); // the Medic is busy 09:00–09:30
    const day6 = await listSlots({
      practiceId: c.practiceId,
      visitTypeId: c.controlVisitTypeId,
      physicianId: c.physicianId,
      from: at(6, 0),
      to: at(6, 23),
    });
    const lastHalfHour = new Date(day6[day6.length - 1].startsAt);
    const hourBeforeClose = new Date(lastHalfHour.getTime() - 30 * 60_000);
    const mailbox = collector();

    const result = await freeSlotsByKey(key);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const starts = result.slots.map((s) => iso(s.startsAt));
    expect(starts).not.toContain(iso(lastHalfHour)); // runs past the Medic's hours
    expect(starts).not.toContain(iso(at(6, 8, 30))); // runs into 09:00
    expect(starts).toContain(iso(hourBeforeClose));
    expect(starts).toContain(iso(at(6, 8)));
    expect(starts).toContain(iso(at(6, 9, 30)));

    for (const wanted of [lastHalfHour, at(6, 8, 30)]) {
      expect(await moveAppointmentByKey(key, iso(wanted), new Date(), { email: mailbox.send })).toEqual({
        ok: false,
        reason: "unavailable",
      });
    }
    expect(await rowOf(appointmentId)).toMatchObject({ startsAt: at(5), endsAt: at(5, 9) });
    expect(mailbox.sent).toHaveLength(0);

    expect(await moveAppointmentByKey(key, iso(at(6, 8)), new Date(), { email: mailbox.send })).toEqual({ ok: true });
    expect(await rowOf(appointmentId)).toMatchObject({ startsAt: at(6, 8), endsAt: at(6, 9) });
  });
});

describe("«Mut»: a wrong key", () => {
  it("offers no hours and moves nothing: a made-up key, a cut one, or a real secret under another Cabinet", async () => {
    const c = await seedCabinet();
    const other = await seedCabinet();
    const { appointmentId, key } = await bookWithKey(c, at(5));
    const secret = key.slice(key.indexOf(".") + 1);
    const mailbox = collector();

    for (const wrong of [`${c.practiceId}.${"x".repeat(43)}`, key.slice(0, -1), `${other.practiceId}.${secret}`, secret, ""]) {
      expect(await freeSlotsByKey(wrong)).toEqual({ ok: false, reason: "invalid" });
      expect(await moveAppointmentByKey(wrong, iso(at(7, 10)), new Date(), { email: mailbox.send })).toEqual({
        ok: false,
        reason: "invalid",
      });
    }
    expect(await rowOf(appointmentId)).toMatchObject({ status: "booked", startsAt: at(5) });
    expect(mailbox.sent).toHaveLength(0);
  });
});
