import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { handleReminderReply } from "@/features/reception/server/reconfirm";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import { markNoShows } from "@/features/schedule/server/no-show";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// #51: a «da» to the reminder confirms the appointment it was about, and a
// confirmed appointment is never marked Neprezentat afterwards. Only an answer
// to a recent reminder counts: a «da» in another conversation confirms nothing.

let practiceId: string;
let physicianId: string;
let visitTypeId: string;
let staff: PracticeContext;

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const HOUR = 3_600_000;
// Each booking its own hour: one physician, never two appointments at once.
let slot = 0;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_reply_${randomUUID().slice(0, 12)}`, name: "Cabinet Memento", specialty: "cardiologie" })
    .returning({ id: practices.id });
  practiceId = p.id;
  const [d] = await db1
    .insert(members)
    .values({ practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Memento", specialty: "cardiologie" })
    .returning({ id: members.id });
  physicianId = d.id;
  const [a] = await db1
    .insert(members)
    .values({ practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "assistant", displayName: "Asistenta" })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId, name: "Control cardiologie", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  visitTypeId = vt.id;
  staff = { practiceId, memberId: a.id, isAdmin: false, clinicalRole: "assistant" };
});

/** An appointment `daysAhead` from now, with its T-24 reminder sent `remindedHoursAgo` ago (null: none). */
async function bookReminded(daysAhead: number, remindedHoursAgo: number | null) {
  const tel = phone();
  slot += 1;
  const startsAt = new Date(Date.now() + daysAhead * 86_400_000 + slot * HOUR);
  startsAt.setMinutes(0, 0, 0);
  const booked = await bookAppointmentForContext(staff, {
    visitTypeId,
    physicianId,
    startsAt,
    patient: { name: "Pacient Memento", phone: tel },
    channel: "staff",
  });
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  if (remindedHoursAgo !== null) {
    await db1
      .update(appointments)
      .set({ reminderT24SentAt: new Date(Date.now() - remindedHoursAgo * HOUR) })
      .where(eq(appointments.id, booked.appointmentId));
  }
  return { phone: tel, appointmentId: booked.appointmentId, patientId: booked.patientId!, startsAt };
}

const statusOf = async (id: string) =>
  (await db1.select({ status: appointments.status }).from(appointments).where(eq(appointments.id, id)))[0].status;

/**
 * The WhatsApp thread as the webhook sees it: the reminder line (at its
 * sent-stamp), optionally another cabinet message after it, then the reply.
 */
async function reply(appt: { phone: string; appointmentId: string }, body: string, opts: { cabinetSaidSince?: string } = {}) {
  const [row] = await db1
    .select({ t24: appointments.reminderT24SentAt })
    .from(appointments)
    .where(eq(appointments.id, appt.appointmentId));
  const remindedAt = row.t24 ?? new Date(Date.now() - 2 * HOUR);
  const messages = [
    { role: "agent", body: "Vă reamintim programarea de mâine.", ts: remindedAt.toISOString() },
    ...(opts.cabinetSaidSince
      ? [{ role: "agent", body: opts.cabinetSaidSince, ts: new Date(remindedAt.getTime() + HOUR).toISOString() }]
      : []),
    { role: "patient", body, ts: new Date().toISOString() },
  ];
  const [conv] = await runWithPracticeContext(staff, async (tx) =>
    (await tx.execute(sql`
      insert into tier2.conversations (practice_id, patient_phone, channel, messages)
      values (${practiceId}, ${appt.phone}, 'whatsapp', ${JSON.stringify(messages)}::jsonb)
      on conflict on constraint conversations_thread_unique do update set messages = excluded.messages
      returning id
    `)) as unknown as { id: string }[],
  );
  return handleReminderReply({ practiceId, conversationId: conv.id, patientPhone: appt.phone, body });
}

describe("a reply to the reminder (#51)", () => {
  it("«da» confirms the appointment it was about, and it is never marked Neprezentat", async () => {
    const appt = await bookReminded(1, 2);
    expect(await reply(appt, "Da, vin")).toMatch(/^Vă mulțumim! Programarea de .+ este confirmată\.$/);
    expect(await statusOf(appt.appointmentId)).toBe("confirmed");

    // After its time, the no-show sweep leaves a confirmed appointment alone.
    await markNoShows(new Date(appt.startsAt.getTime() + HOUR), { practiceIds: [practiceId] });
    expect(await statusOf(appt.appointmentId)).toBe("confirmed");
  });

  it("accepts the plain variants of yes", async () => {
    for (const body of ["ok", "Confirm", "Vin, mulțumesc!", "DA"]) {
      const appt = await bookReminded(1, 2);
      expect(await reply(appt, body), body).not.toBeNull();
      expect(await statusOf(appt.appointmentId), body).toBe("confirmed");
    }
  });

  it("a yes with a request attached goes to the agent whole", async () => {
    const appt = await bookReminded(1, 2);
    expect(await reply(appt, "Da, dar vreau să mut ora")).toBeNull();
    expect(await statusOf(appt.appointmentId)).toBe("booked");
  });

  it("«da» without a recent reminder confirms nothing", async () => {
    const appt = await bookReminded(3, null);
    expect(await reply(appt, "da")).toBeNull();
    expect(await statusOf(appt.appointmentId)).toBe("booked");
  });

  it("«da» to something the cabinet said after the reminder is not a «da» to the reminder", async () => {
    const appt = await bookReminded(1, 5);
    expect(await reply(appt, "da", { cabinetSaidSince: "Doriți să vă trimit adresa cabinetului?" })).toBeNull();
    expect(await statusOf(appt.appointmentId)).toBe("booked");
  });

  it("«nu pot» confirms nothing and goes on to the reception agent", async () => {
    const appt = await bookReminded(1, 2);
    expect(await reply(appt, "Nu pot")).toBeNull();
    expect(await statusOf(appt.appointmentId)).toBe("booked");
  });

  it("a family on one phone, both reminded: nothing is guessed", async () => {
    const mother = await bookReminded(1, 2);
    slot += 1;
    const startsAt = new Date(Date.now() + 86_400_000 + slot * HOUR);
    startsAt.setMinutes(0, 0, 0);
    const child = await bookAppointmentForContext(staff, {
      visitTypeId,
      physicianId,
      startsAt,
      patient: { name: "Copil Memento", phone: mother.phone, confirmedNew: true },
      channel: "staff",
    });
    if (!child.ok) throw new Error(JSON.stringify(child));
    await db1
      .update(appointments)
      .set({ reminderT24SentAt: new Date(Date.now() - 2 * HOUR) })
      .where(eq(appointments.id, child.appointmentId));
    expect(await reply(mother, "da")).toBeNull();
    expect(await statusOf(mother.appointmentId)).toBe("booked");
    expect(await statusOf(child.appointmentId)).toBe("booked");
  });
});
