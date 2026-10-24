import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { PatientEmail } from "@/features/notifications/server/patient-email";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointmentActionKeys, appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #71 (spec #65): the e-mails about a Programare link to a public page
// (/programare/<key>). Opening the page changes nothing; only its buttons act:
// «Confirm prezența» puts the Programare on «confirmată» (so it is never
// marked a neprezentare), «Anulez» cancels it until the Cabinet's deadline
// (the self-service window, 24 h by default). After the deadline the page
// tells the Pacient to call the Cabinet. A wrong key opens nothing.

const { bookAppointmentForContext } = await import("@/features/schedule/server/appointments");
const { mintAppointmentKey } = await import("@/features/schedule/server/action-key");
const { cancelAppointmentByKey, confirmAppointmentByKey, openAppointmentByKey } = await import("@/features/schedule/server/action-link");
const { markNoShows } = await import("@/features/schedule/server/no-show");

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const hours = (n: number) => new Date(Date.now() + n * 3_600_000);

async function seedCabinet(settings: Record<string, unknown> = {}) {
  const suffix = randomUUID().slice(0, 12);
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_action_${suffix}`,
      name: "Cabinet Cardio Vita",
      specialty: "cardiologie",
      addressLine: "Str. Lalelelor 4",
      city: "București",
      contactPhone: "+40 21 300 1000",
      settings,
    })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Ana Ionescu",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };
  return { practiceId: p.id, visitTypeId: vt.id, ctx };
}

type Cabinet = Awaited<ReturnType<typeof seedCabinet>>;
let cabinet: Cabinet;

beforeAll(async () => {
  cabinet = await seedCabinet();
});

/** A Programare `inHours` from now, booked from the calendar, with its key. */
async function bookWithKey(c: Cabinet, inHours: number) {
  const startsAt = hours(inHours);
  startsAt.setUTCSeconds(0, 0);
  // Its own Medic, so two Programări at the same hour never collide.
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: c.practiceId,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Ana Ionescu",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  const booked = await bookAppointmentForContext(
    c.ctx,
    {
      visitTypeId: c.visitTypeId,
      physicianId: doc.id,
      startsAt,
      channel: "staff",
      patient: { name: "Ion Popescu", phone: phone(), email: "ion.popescu@example.com" },
    },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(booked.error.message);
  const key = await mintAppointmentKey({ practiceId: c.practiceId, appointmentId: booked.appointmentId });
  if (!key) throw new Error("no key");
  return { appointmentId: booked.appointmentId, key, startsAt, physicianId: doc.id };
}

async function statusOf(appointmentId: string) {
  const [row] = await db1
    .select({ status: appointments.status })
    .from(appointments)
    .where(eq(appointments.id, appointmentId));
  return row.status;
}

describe("the Programare's page, opened from the e-mail", () => {
  it("shows the Programare and changes nothing", async () => {
    const { appointmentId, key, startsAt } = await bookWithKey(cabinet, 72);

    const page = await openAppointmentByKey(key);

    expect(page).toMatchObject({
      found: true,
      practiceName: "Cabinet Cardio Vita",
      physicianName: "Dr. Ana Ionescu",
      visitTypeName: "Consultație cardiologie",
      practicePhone: "+40 21 300 1000",
      state: "booked",
      canConfirm: true,
      canCancel: true,
    });
    if (page.found) expect(page.startsAt.getTime()).toBe(startsAt.getTime());
    expect(await statusOf(appointmentId)).toBe("booked");
  });
});

describe("the confirmation e-mail", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("links to the Programare's page, and the link opens that Programare", async () => {
    vi.stubEnv("APP_URL", "https://app.neuralmed.test");
    const sent: PatientEmail[] = [];
    const startsAt = hours(72);
    startsAt.setUTCMinutes(0, 0, 0);
    const booked = await bookAppointmentForContext(
      cabinet.ctx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: (await bookWithKey(cabinet, 1)).physicianId,
        startsAt,
        channel: "staff",
        patient: { name: "Maria Ionescu", phone: phone(), email: "maria.ionescu@example.com" },
      },
      { email: async (e) => (sent.push(e), true) },
    );
    expect(booked.ok).toBe(true);

    expect(sent).toHaveLength(1);
    const link = /https:\/\/app\.neuralmed\.test\/programare\/([^\s"]+)/.exec(sent[0].text);
    expect(link).not.toBeNull();
    expect(sent[0].html).toContain(`href="${link![0]}"`);
    const page = await openAppointmentByKey(decodeURIComponent(link![1]));
    expect(page).toMatchObject({ found: true, state: "booked" });
    if (page.found) expect(page.startsAt.getTime()).toBe(startsAt.getTime());
  });
});

describe("the key of a Programare", () => {
  it("is stored only as its hash", async () => {
    const { appointmentId, key } = await bookWithKey(cabinet, 72);
    const secret = key.slice(key.indexOf(".") + 1);

    const rows = await db1
      .select()
      .from(appointmentActionKeys)
      .where(eq(appointmentActionKeys.appointmentId, appointmentId));

    expect(rows).toHaveLength(1);
    expect(rows[0].practiceId).toBe(cabinet.practiceId);
    expect(rows[0].keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(secret);
  });

  it("each e-mail gets its own key, and a newer one leaves the older link working", async () => {
    const { appointmentId, key: first } = await bookWithKey(cabinet, 72);
    const second = await mintAppointmentKey({ practiceId: cabinet.practiceId, appointmentId });

    expect(second).not.toBe(first);
    expect(await openAppointmentByKey(first)).toMatchObject({ found: true });
    expect(await openAppointmentByKey(second!)).toMatchObject({ found: true });
  });

  it("is minted only for a Programare of the Cabinet named", async () => {
    const { appointmentId } = await bookWithKey(cabinet, 72);
    const other = await seedCabinet();
    expect(await mintAppointmentKey({ practiceId: other.practiceId, appointmentId })).toBeNull();
  });
});

describe("«Confirm prezența»", () => {
  it("confirms the Programare, which is then never marked a neprezentare", async () => {
    const { appointmentId, key, startsAt } = await bookWithKey(cabinet, 72);

    expect(await confirmAppointmentByKey(key)).toEqual({ ok: true });

    expect(await statusOf(appointmentId)).toBe("confirmed");
    expect(await openAppointmentByKey(key)).toMatchObject({ state: "confirmed", canConfirm: false, canCancel: true });
    await markNoShows(new Date(startsAt.getTime() + 3_600_000), { practiceIds: [cabinet.practiceId] });
    expect(await statusOf(appointmentId)).toBe("confirmed");
  });

  it("a booked Programare left unconfirmed is still marked a neprezentare (the contrast)", async () => {
    const { appointmentId, startsAt } = await bookWithKey(cabinet, 72);
    await markNoShows(new Date(startsAt.getTime() + 3_600_000), { practiceIds: [cabinet.practiceId] });
    expect(await statusOf(appointmentId)).toBe("no_show");
  });

  it("a second press is harmless", async () => {
    const { appointmentId, key } = await bookWithKey(cabinet, 72);
    await confirmAppointmentByKey(key);
    expect(await confirmAppointmentByKey(key)).toEqual({ ok: true });
    expect(await statusOf(appointmentId)).toBe("confirmed");
  });
});

describe("«Anulez»", () => {
  it("cancels the Programare before the Cabinet's deadline (24 h by default)", async () => {
    const { appointmentId, key } = await bookWithKey(cabinet, 30);

    expect(await cancelAppointmentByKey(key)).toEqual({ ok: true });

    expect(await statusOf(appointmentId)).toBe("cancelled");
    expect(await openAppointmentByKey(key)).toMatchObject({ state: "cancelled", canConfirm: false, canCancel: false });
    // Pressed again, from another tab: nothing more happens.
    expect(await cancelAppointmentByKey(key)).toEqual({ ok: false, reason: "closed" });
  });

  it("a confirmed Programare can still be cancelled before the deadline", async () => {
    const { appointmentId, key } = await bookWithKey(cabinet, 72);
    await confirmAppointmentByKey(key);
    expect(await cancelAppointmentByKey(key)).toEqual({ ok: true });
    expect(await statusOf(appointmentId)).toBe("cancelled");
  });
});

describe("the Cabinet's deadline", () => {
  it("after it, «Anulez» changes nothing and the page offers the Cabinet's phone instead", async () => {
    const { appointmentId, key } = await bookWithKey(cabinet, 20);

    expect(await openAppointmentByKey(key)).toMatchObject({
      state: "booked",
      canConfirm: true,
      canCancel: false,
      cancelHours: 24,
      practicePhone: "+40 21 300 1000",
    });
    expect(await cancelAppointmentByKey(key)).toEqual({ ok: false, reason: "too_late" });
    expect(await statusOf(appointmentId)).toBe("booked");
    // Confirming has no deadline: the Pacient can still say they are coming.
    expect(await confirmAppointmentByKey(key)).toEqual({ ok: true });
  });

  it("is the Cabinet's own self-service window when it set one", async () => {
    const short = await seedCabinet({ minHoursBefore: 2 });
    const soon = await bookWithKey(short, 3);
    expect(await openAppointmentByKey(soon.key)).toMatchObject({ canCancel: true, cancelHours: 2 });
    expect(await cancelAppointmentByKey(soon.key)).toEqual({ ok: true });

    const tooSoon = await bookWithKey(short, 1);
    expect(await cancelAppointmentByKey(tooSoon.key)).toEqual({ ok: false, reason: "too_late" });
    expect(await statusOf(tooSoon.appointmentId)).toBe("booked");
  });

  it("a Programare that has started can no longer be confirmed or cancelled", async () => {
    const { appointmentId, key, startsAt } = await bookWithKey(cabinet, 72);
    const later = new Date(startsAt.getTime() + 60_000);

    expect(await openAppointmentByKey(key, later)).toMatchObject({ state: "past", canConfirm: false, canCancel: false });
    expect(await confirmAppointmentByKey(key, later)).toEqual({ ok: false, reason: "closed" });
    expect(await cancelAppointmentByKey(key, later)).toEqual({ ok: false, reason: "too_late" });
    expect(await statusOf(appointmentId)).toBe("booked");
  });
});

describe("a wrong key", () => {
  it("opens nothing: a made-up key, a cut one, or a real secret under another Cabinet", async () => {
    const { appointmentId, key } = await bookWithKey(cabinet, 72);
    const other = await seedCabinet();
    const secret = key.slice(key.indexOf(".") + 1);

    for (const wrong of [
      `${cabinet.practiceId}.${"x".repeat(43)}`,
      key.slice(0, -1),
      `${other.practiceId}.${secret}`,
      secret,
      "",
    ]) {
      expect(await openAppointmentByKey(wrong)).toEqual({ found: false });
      expect(await confirmAppointmentByKey(wrong)).toEqual({ ok: false, reason: "invalid" });
      expect(await cancelAppointmentByKey(wrong)).toEqual({ ok: false, reason: "invalid" });
    }
    expect(await statusOf(appointmentId)).toBe("booked");
  });
});
