import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";

import type { PatientEmail, PatientEmailSender } from "@/features/notifications/server/patient-email";
import type { PracticeContext } from "@/lib/auth/context";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #87: a new Programare from the portal, at a Cabinet where the person
// is already a Pacient, only for the visit types the Cabinet allows online
// (0122, set by the admin in Organizație › Recepție), with a Medic who does it,
// at a free hour of the slot engine. It goes through the funnel with Canal
// «portal»: the confirmation e-mail leaves like for any Programare. Anything
// outside what the account may book writes nothing.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { bookAppointmentForContext } = await import("@/features/schedule/server/appointments");
const { bookFromPortal, portalBookingOptions, portalBookingSlots } = await import("@/features/portal/server/booking");
const { getOnlineBooking, setVisitTypeOnline } = await import("@/features/reception/server/receptionActions");

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const mail = () => `rezervare.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email: string): PatientPortalContext => ({ clerkUserId: `user_pb_${randomUUID().slice(0, 12)}`, email });

function at(daysAhead: number, hourUtc = 8): Date {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
}

async function cabinet(name: string) {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_pb_${randomUUID().slice(0, 12)}`, name, specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: `Dr. ${name}`, specialty: "cardiologie" })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: doc.id, weekday, startTime: "08:00", endTime: "18:00" });
  }
  const [online] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Control", specialty: "cardiologie", durationMin: 30, onlineBooking: true })
    .returning({ id: visitTypes.id });
  const [offline] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Prima consultație", specialty: "cardiologie", durationMin: 60 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: doc.id, isAdmin: true, clinicalRole: "physician" };
  return { ctx, physicianId: doc.id, online: online.id, offline: offline.id };
}

type Cabinet = Awaited<ReturnType<typeof cabinet>>;

/** A Pacient of the Cabinet (registered by an earlier booking from the calendar). */
async function patientAt(c: Cabinet, email: string) {
  const booked = await bookAppointmentForContext(
    c.ctx,
    { visitTypeId: c.offline, physicianId: c.physicianId, startsAt: at(20, 14), channel: "staff", patient: { name: "Ana Pop", phone: phone(), email } },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  return booked.patientId;
}

function mailbox() {
  const sent: PatientEmail[] = [];
  const email: PatientEmailSender = async (e) => (sent.push(e), true);
  return { sent, email };
}

describe("«Programare nouă» from the portal (#87)", () => {
  it("offers only the visit types the Cabinet allows online, with their Medic", async () => {
    const email = mail();
    const c = await cabinet("Online A");
    const patientId = await patientAt(c, email);
    await cabinet("Nu e al lui"); // a Cabinet the person is not a Pacient of

    const options = await portalBookingOptions(account(email));
    expect(options).toEqual([
      {
        id: patientId,
        fullName: "Ana Pop",
        relation: "self",
        practices: [{ id: c.ctx.practiceId, name: "Online A", visitTypes: [{ id: c.online, name: "Control", durationMin: 30, physicians: [{ id: c.physicianId, name: "Dr. Online A" }] }] }],
      },
    ]);
  });

  it("books a free hour through the funnel, Canal «portal», with the confirmation e-mail", async () => {
    const email = mail();
    const c = await cabinet("Online B");
    const patientId = await patientAt(c, email);
    const ctx = account(email);
    const choice = { patientId, practiceId: c.ctx.practiceId, visitTypeId: c.online, physicianId: c.physicianId };

    const free = await portalBookingSlots(ctx, choice);
    if (!free.ok) throw new Error("no hours");
    const hour = free.slots.find((s) => s.startsAt.getTime() >= at(3).getTime())!.startsAt;
    const box = mailbox();
    const booked = await bookFromPortal(ctx, { ...choice, startsAt: hour.toISOString() }, new Date(), { email: box.email });
    if (!booked.ok) throw new Error(JSON.stringify(booked));

    const [row] = await db1.select().from(appointments).where(eq(appointments.id, booked.appointmentId));
    expect(row).toMatchObject({ channel: "portal", status: "booked", patientRef: patientId, visitTypeId: c.online, physicianId: c.physicianId });
    expect(row.startsAt.getTime()).toBe(hour.getTime());
    expect(box.sent.map((e) => e.kind)).toEqual(["appointment_confirmation"]);

    const audit = await admin`select action from audit.access_log where actor_clerk_id = ${ctx.clerkUserId} and resource_id = ${booked.appointmentId}`;
    expect(audit.map((r) => r.action)).toEqual(["appointment_portal_book.write"]);

    // The same hour again: taken.
    expect(await bookFromPortal(ctx, { ...choice, startsAt: hour.toISOString() })).toEqual({ ok: false, reason: "unavailable" });
  });

  it("refuses what the account may not book, and writes nothing", async () => {
    const email = mail();
    const c = await cabinet("Online C");
    const other = await cabinet("Online D");
    const patientId = await patientAt(c, email);
    const ctx = account(email);
    const startsAt = at(4).toISOString();
    const base = { patientId, practiceId: c.ctx.practiceId, visitTypeId: c.online, physicianId: c.physicianId, startsAt };

    const refused = [
      { ...base, visitTypeId: c.offline }, // not allowed online
      { ...base, practiceId: other.ctx.practiceId, visitTypeId: other.online, physicianId: other.physicianId }, // not a Pacient there
      { ...base, physicianId: other.physicianId }, // another Cabinet's Medic
      { ...base, patientId: randomUUID() }, // not one of the account's Pacienți
    ];
    for (const choice of refused) expect(await bookFromPortal(ctx, choice)).toEqual({ ok: false, reason: "invalid" });
    expect(await bookFromPortal(account(mail()), base)).toEqual({ ok: false, reason: "invalid" });
    // An hour the page does not offer (03:00 UTC is outside the Medic's day).
    expect(await bookFromPortal(ctx, { ...base, startsAt: at(4, 3).toISOString() })).toEqual({ ok: false, reason: "unavailable" });

    const rows = await db1.select().from(appointments).where(eq(appointments.patientRef, patientId));
    expect(rows.map((r) => r.channel)).toEqual(["staff"]);
  });
});

describe("«Se poate programa online» in Organizație › Recepție (#87)", () => {
  it("the admin ticks it; anyone else only reads it", async () => {
    const c = await cabinet("Setare");
    state.ctx = c.ctx;
    expect((await getOnlineBooking()).types.map((t) => [t.name, t.online])).toEqual([
      ["Control", true],
      ["Prima consultație", false],
    ]);
    expect(await setVisitTypeOnline({ id: c.offline, online: true })).toEqual({ ok: true });
    expect((await getOnlineBooking()).types.find((t) => t.id === c.offline)?.online).toBe(true);

    state.ctx = { ...c.ctx, isAdmin: false };
    expect(await setVisitTypeOnline({ id: c.offline, online: false })).toEqual({
      ok: false,
      error: "Doar administratorul poate schimba setările.",
    });
    // Another Cabinet's visit type is not found.
    const other = await cabinet("Alt cabinet");
    state.ctx = c.ctx;
    expect(await setVisitTypeOnline({ id: other.online, online: false })).toEqual({ ok: false, error: "Tipul de vizită nu a fost găsit." });
  });
});
