import { randomUUID } from "node:crypto";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, patientEmailLog, practices, visitTypes } from "@/lib/db/tier1/schema";
import { DEMO_MAIL_DAILY_CAP } from "@/lib/demo/mail";

// Ticket #115 (spec #65): on the demo, the Programare's e-mails — the
// confirmation, the move, the cancellation and the memento — are no longer
// stopped before the sender. They reach the one patient sender, whose demo
// rule decides:
//   - a demo Pacient's invented address receives nothing, and the attempt is
//     a row «Omis (demo)» in the jurnalul emailurilor;
//   - a real address gets the e-mail, «[Demo]» in the subject, its links on
//     demo.neuralmed.io, within the demo's daily e-mail limit.
// Venit direct and the reception test cabinet still send nothing.
//
// The real sender runs; only Resend is faked (its endpoint is injected).

type ResendCall = { url: string; body: { to: string[]; subject: string; html?: string; text?: string } };

function fakeResend() {
  const calls: ResendCall[] = [];
  const post = async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return Response.json({ id: `re_demo_${calls.length}` });
  };
  /** The messages Resend got for one address (the memento's cron also picks up other suites' rows). */
  const to = (address: string) => calls.filter((c) => c.body.to.includes(address));
  return { calls, post, to };
}

const { createPatientEmailSender } = await import("@/features/notifications/server/patient-email");
const { listPatientEmailLog } = await import("@/features/notifications/server/patient-email-log");
const { bookAppointmentForContext, cancelAppointmentForContext, rescheduleAppointmentForContext } = await import(
  "@/features/schedule/server/appointments"
);
const { registerDirectArrivalForContext } = await import("@/features/schedule/server/direct-arrival");
const { sendDueReminders } = await import("@/inngest/send-reminders");

const DEMO_URL = "https://demo.neuralmed.io";

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

/** A morning a few days out, on the hour. */
function slot(daysAhead: number, hourUtc = 8): Date {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
}

const hoursBefore = (at: Date, h: number) => new Date(at.getTime() - h * 3_600_000);

async function seedCabinet(settings: Record<string, unknown> = {}) {
  const suffix = randomUUID().slice(0, 12);
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_demo_mail_${suffix}`,
      name: "Cabinet Demo Vita",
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
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1
      .insert(memberAvailability)
      .values({ practiceId: p.id, memberId: doc.id, weekday, startTime: "08:00", endTime: "18:00" });
  }
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  const [receptionist] = await db1
    .insert(members)
    .values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "receptionist",
      displayName: "Recepția Demo",
    })
    .returning({ id: members.id });
  const ctx: PracticeContext = {
    practiceId: p.id,
    memberId: receptionist.id,
    isAdmin: false,
    clinicalRole: "receptionist",
  };
  return { practiceId: p.id, physicianId: doc.id, visitTypeId: vt.id, ctx };
}

type Cabinet = Awaited<ReturnType<typeof seedCabinet>>;

/** Book, memento, move, cancel: the four e-mails of one Programare, through `send`. */
async function everyEmail(
  cabinet: Cabinet,
  to: string,
  send: ReturnType<typeof createPatientEmailSender>,
  daysAhead: number,
) {
  const startsAt = slot(daysAhead);
  const booked = await bookAppointmentForContext(
    cabinet.ctx,
    {
      visitTypeId: cabinet.visitTypeId,
      physicianId: cabinet.physicianId,
      startsAt,
      patient: { name: "Vizitator Demo", phone: phone(), email: to },
      channel: "staff",
    },
    { email: send },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  await sendDueReminders({ now: hoursBefore(startsAt, 23), email: send });
  expect(
    await rescheduleAppointmentForContext(
      cabinet.ctx,
      { appointmentId: booked.appointmentId, startsAt: slot(daysAhead, 11) },
      { email: send },
    ),
  ).toEqual({ ok: true });
  expect(
    await cancelAppointmentForContext(cabinet.ctx, { appointmentId: booked.appointmentId }, { email: send }),
  ).toEqual({ ok: true });
}

const APPOINTMENT_KINDS = [
  "appointment_cancelled",
  "appointment_confirmation",
  "appointment_moved",
  "appointment_reminder",
];

let cabinet: Cabinet;

beforeAll(async () => {
  cabinet = await seedCabinet();
});

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "1");
  vi.stubEnv("APP_URL", DEMO_URL);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the Programare's e-mails on the demo (ticket #115)", () => {
  it("a demo Pacient's invented address: nothing leaves, each e-mail is a row «Omis (demo)»", async () => {
    const resend = fakeResend();
    const send = createPatientEmailSender({ post: resend.post, apiKey: () => "re_test_key" });
    const lab = await seedCabinet();

    const invented = `pacient.${randomUUID().slice(0, 6)}@example.com`;
    await everyEmail(lab, invented, send, 3);

    expect(resend.to(invented)).toHaveLength(0);
    const rows = await listPatientEmailLog({ practiceId: lab.practiceId });
    expect(rows.map((r) => r.kind).sort()).toEqual(APPOINTMENT_KINDS);
    for (const row of rows) expect(row).toMatchObject({ outcome: "skipped", error: "demo_address" });
  });

  it("a real address: every e-mail goes out marked [Demo], its links on demo.neuralmed.io", async () => {
    const resend = fakeResend();
    const send = createPatientEmailSender({ post: resend.post, apiKey: () => "re_test_key" });
    const to = `vizitator.${randomUUID().slice(0, 6)}@gmail.com`;

    await everyEmail(cabinet, to, send, 4);

    const mine = resend.to(to);
    expect(mine).toHaveLength(4);
    for (const call of mine) expect(call.body.subject).toMatch(/^\[Demo\] /);

    // The confirmation and the memento carry the Programare's page
    // (Confirm prezența / Mut / Anulez).
    const withPage = mine.filter((c) => /^\[Demo\] (Programare confirmată|Memento)/.test(c.body.subject));
    expect(withPage).toHaveLength(2);
    for (const call of withPage) expect(call.body.html).toContain(`${DEMO_URL}/programare/`);

    const rows = await listPatientEmailLog({ practiceId: cabinet.practiceId, outcome: "sent" });
    expect(rows.map((r) => r.kind).sort()).toEqual(expect.arrayContaining(APPOINTMENT_KINDS));
  });

  it("the demo's daily e-mail limit holds: past it, a real address is skipped too", async () => {
    const resend = fakeResend();
    const send = createPatientEmailSender({ post: resend.post, apiKey: () => "re_test_key" });
    const capped = await seedCabinet();
    // Today's sends so far, at the limit.
    await db1.insert(patientEmailLog).values(
      Array.from({ length: DEMO_MAIL_DAILY_CAP }, () => ({
        kind: "appointment_confirmation",
        practiceId: capped.practiceId,
        recipientMasked: "vi***@g***.com",
        outcome: "sent",
      })),
    );

    const booked = await bookAppointmentForContext(
      capped.ctx,
      {
        visitTypeId: capped.visitTypeId,
        physicianId: capped.physicianId,
        startsAt: slot(5),
        patient: { name: "Vizitator Demo", phone: phone(), email: "vizitator.limita@gmail.com" },
        channel: "staff",
      },
      { email: send },
    );

    expect(booked.ok).toBe(true);
    expect(resend.to("vizitator.limita@gmail.com")).toHaveLength(0);
    const [row] = await listPatientEmailLog({ practiceId: capped.practiceId, outcome: "skipped" });
    expect(row).toMatchObject({ kind: "appointment_confirmation", error: "demo_cap" });
  });

  it("Venit direct and the reception test cabinet still send nothing", async () => {
    const resend = fakeResend();
    const send = createPatientEmailSender({ post: resend.post, apiKey: () => "re_test_key" });

    const desk = await seedCabinet();
    const arrived = await registerDirectArrivalForContext(
      desk.ctx,
      {
        visitTypeId: desk.visitTypeId,
        physicianId: desk.physicianId,
        patient: { name: "Petre Sosit", phone: phone(), email: "petre.sosit@gmail.com" },
      },
      { email: send },
    );
    expect(arrived.ok).toBe(true);
    if (arrived.ok) {
      await cancelAppointmentForContext(desk.ctx, { appointmentId: arrived.appointmentId }, { email: send });
    }

    const lab = await seedCabinet({ receptionTest: true });
    await everyEmail(lab, "pacient.laborator@gmail.com", send, 6);

    expect(resend.to("petre.sosit@gmail.com")).toHaveLength(0);
    expect(resend.to("pacient.laborator@gmail.com")).toHaveLength(0);
    expect(await listPatientEmailLog({ practiceId: desk.practiceId })).toEqual([]);
    expect(await listPatientEmailLog({ practiceId: lab.practiceId })).toEqual([]);
  });
});
