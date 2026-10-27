import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #86: in the portal, the account confirms, moves and cancels the
// Programări of its Pacienți (its own and its Persoane în grijă), at every
// cabinet, until the Cabinet's deadline, through the e-mail page's rules and
// the scheduling funnel. Each write is on the audit log as this account's,
// through the portal. Another account's Programare answers like one that does
// not exist. With patient accounts on, the e-mails' buttons lead here.

const { bookAppointmentForContext } = await import("@/features/schedule/server/appointments");
const { actOnPortalAppointment, getPortalAppointment, listPortalAppointments, portalFreeSlots } = await import(
  "@/features/portal/server/appointments"
);
const { appointmentPageUrl } = await import("@/features/schedule/server/confirmation");

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());
afterEach(() => vi.unstubAllEnvs());

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const mail = () => `portal.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email: string): PatientPortalContext => ({ clerkUserId: `user_pa_${randomUUID().slice(0, 12)}`, email });

/** `daysAhead` days out at `hourUtc`:00 UTC (inside 08:00–18:00 Bucharest). */
function at(daysAhead: number, hourUtc = 8): Date {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
}

async function cabinet(name: string) {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_pa_${randomUUID().slice(0, 12)}`, name, specialty: "cardiologie", contactPhone: "+40 21 300 1000" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: `Dr. ${name}`, specialty: "cardiologie" })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: doc.id, weekday, startTime: "08:00", endTime: "18:00" });
  }
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consultație", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };
  return { ctx, visitTypeId: vt.id };
}

type Cabinet = Awaited<ReturnType<typeof cabinet>>;

/** A Programare booked from the calendar, for a Pacient on this email. */
async function book(c: Cabinet, startsAt: Date, patient: { name: string; email?: string; dateOfBirth?: string; phone?: string }) {
  const booked = await bookAppointmentForContext(
    c.ctx,
    {
      visitTypeId: c.visitTypeId,
      physicianId: c.ctx.memberId,
      startsAt,
      channel: "staff",
      patient: { name: patient.name, phone: patient.phone ?? phone(), email: patient.email, dateOfBirth: patient.dateOfBirth },
    },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  return booked.appointmentId;
}

const row = async (id: string) => (await db1.select().from(appointments).where(eq(appointments.id, id)))[0];

describe("the account's Programări in the portal (#86)", () => {
  it("lists them from every cabinet, with what each one offers", async () => {
    const email = mail();
    const [a, b] = [await cabinet("Unu"), await cabinet("Doi")];
    const later = await book(a, at(5), { name: "Ana Popescu", email });
    const soon = await book(b, new Date(Date.now() + 3 * 3_600_000), { name: "Ana Popescu", email });
    const list = await listPortalAppointments(account(email));
    const byId = new Map(list.map((x) => [x.id, x]));
    expect(byId.get(later)).toMatchObject({ canConfirm: true, canChange: true, practiceName: "Unu" });
    // Inside the Cabinet's 24 h: confirm only, the phone for the rest.
    expect(byId.get(soon)).toMatchObject({ canConfirm: true, canChange: false, practiceName: "Doi" });
  });

  it("confirms, moves and cancels through the funnel, recorded as the account's", async () => {
    const email = mail();
    const c = await cabinet("Trei");
    const id = await book(c, at(4), { name: "Ion Pop", email });
    const ctx = account(email);

    expect(await actOnPortalAppointment(ctx, id, { kind: "confirm" })).toEqual({ ok: true });
    expect((await row(id)).status).toBe("confirmed");

    const free = await portalFreeSlots(ctx, id);
    if (!free.ok) throw new Error(JSON.stringify(free));
    // Well past the deadline, so it can still be cancelled after.
    const target = free.slots.find((s) => s.startsAt.getTime() >= at(3).getTime() && s.startsAt.getTime() !== at(4).getTime())!;
    expect(await actOnPortalAppointment(ctx, id, { kind: "move", startsAt: target.startsAt.toISOString() })).toEqual({ ok: true });
    const moved = await row(id);
    expect(moved.startsAt.getTime()).toBe(target.startsAt.getTime());
    // A moved Programare is confirmed again (the funnel's rule).
    expect(moved.status).toBe("booked");

    expect(await actOnPortalAppointment(ctx, id, { kind: "cancel" })).toEqual({ ok: true });
    expect((await row(id)).status).toBe("cancelled");

    const audit = await admin`
      select action from audit.access_log
      where actor_clerk_id = ${ctx.clerkUserId} and resource_id = ${id} order by at, id`;
    expect(audit.map((r) => r.action)).toEqual([
      "appointment_portal_confirm.write",
      "appointment_portal_move.write",
      "appointment_portal_cancel.write",
    ]);
  });

  it("moves only to an hour the page offers, and refuses past the deadline", async () => {
    const email = mail();
    const tel = phone();
    const c = await cabinet("Patru");
    const id = await book(c, at(6), { name: "Mara Ene", email, phone: tel });
    const ctx = account(email);
    expect(await actOnPortalAppointment(ctx, id, { kind: "move", startsAt: at(6, 3).toISOString() })).toEqual({
      ok: false,
      reason: "unavailable",
    });

    const soon = await book(c, new Date(Date.now() + 2 * 3_600_000), { name: "Mara Ene", email, phone: tel });
    expect(await actOnPortalAppointment(ctx, soon, { kind: "cancel" })).toEqual({ ok: false, reason: "too_late" });
    expect((await row(soon)).status).toBe("booked");
  });

  it("acts for a Persoană în grijă too", async () => {
    const email = mail();
    const c = await cabinet("Cinci");
    await book(c, at(8), { name: "Elena Dumitru", email, dateOfBirth: "1984-02-02" });
    const childAppt = await book(c, at(9), { name: "Luca Dumitru", dateOfBirth: "2018-03-03" });
    const ctx = account(email);
    await listPortalAppointments(ctx); // binds the holder
    const child = (await row(childAppt)).patientRef;
    await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via)
                values (${ctx.clerkUserId}, ${child}, 'care', 'staff')`;
    expect(await actOnPortalAppointment(ctx, childAppt, { kind: "confirm" })).toEqual({ ok: true });
    expect((await row(childAppt)).status).toBe("confirmed");
  });

  it("gives another account nothing: not the page, not a single write", async () => {
    const c = await cabinet("Șase");
    const id = await book(c, at(7), { name: "Victor Stan", email: mail() });
    const stranger = account(mail());
    await book(c, at(10), { name: "Altcineva Străin", email: stranger.email });

    expect(await getPortalAppointment(stranger, id)).toBeNull();
    expect(await portalFreeSlots(stranger, id)).toEqual({ ok: false, reason: "invalid" });
    for (const action of [{ kind: "confirm" }, { kind: "cancel" }, { kind: "move", startsAt: at(8).toISOString() }] as const) {
      expect(await actOnPortalAppointment(stranger, id, action)).toEqual({ ok: false, reason: "invalid" });
    }
    const untouched = await row(id);
    expect(untouched.status).toBe("booked");
    expect(untouched.startsAt.getTime()).toBe(at(7).getTime());
  });
});

describe("the e-mails' buttons (#86)", () => {
  it("lead to the Programare in the portal once patient accounts are on, to the key's page until then", async () => {
    const c = await cabinet("Șapte");
    const id = await book(c, at(5), { name: "Dan Radu", email: mail() });
    vi.stubEnv("APP_URL", "https://app.exemplu.ro");

    vi.stubEnv("PATIENT_ACCOUNTS_ENABLED", "0");
    expect(await appointmentPageUrl(c.ctx.practiceId, id)).toMatch(/^https:\/\/app\.exemplu\.ro\/programare\//);

    vi.stubEnv("PATIENT_ACCOUNTS_ENABLED", "1");
    expect(await appointmentPageUrl(c.ctx.practiceId, id)).toBe(`https://app.exemplu.ro/portal/programari/${id}`);
  });
});
