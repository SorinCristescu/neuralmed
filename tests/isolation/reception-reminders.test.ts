import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  sendBookingConfirmation,
  type OutboundTransport,
} from "@/features/reception/server/messages";
import { bookAppointmentForContext, rescheduleAppointmentForContext } from "@/features/schedule/server/appointments";
import { sendDueReminders } from "@/inngest/send-reminders";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// TASK-052 (CI-blocking, live DB): time-warped reminder runs — each window
// fires EXACTLY once per appointment (claim-first stamps), a late booking
// inside the 2h window gets only the T-2 reminder, and outbound messages
// mirror into the patient's conversation thread.
//
// The DB is shared across test files, so every assertion is scoped to this
// test's unique patient phone — global counters would see other seeds.

function collector() {
  const sent: { from: string; to: string; body: string }[] = [];
  const transport: OutboundTransport = async (input) => {
    sent.push(input);
    return { sid: `SMfake${sent.length}` };
  };
  return { sent, transport };
}

async function seedClinic() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_rem_${suffix}`,
      name: "Cabinet Reminders",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    // A REGISTERED WhatsApp sender, because this suite asserts WhatsApp
    // delivery. The fixture used to set only twilioNumber — modelling a
    // cabinet that has no WhatsApp channel — and the cron sent anyway by
    // falling back to the voice number, which live Twilio rejects with 63007.
    whatsappSenderId: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Reminder",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({
      practiceId: practice.id,
      name: "Control cardiologie",
      specialty: "cardiologie",
      durationMin: 30,
    })
    .returning({ id: visitTypes.id });
  const [assistant] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "assistant",
      displayName: "Asistenta Reminder",
    })
    .returning({ id: members.id });
  const staffCtx: PracticeContext = {
    practiceId: practice.id,
    memberId: assistant.id,
    isAdmin: false,
    clinicalRole: "assistant",
  };
  return { practiceId: practice.id, physicianId: doc.id, visitTypeId: vt.id, staffCtx };
}

async function bookAt(
  clinic: Awaited<ReturnType<typeof seedClinic>>,
  startsAt: Date,
  phoneOverride?: string,
  channel: "staff" | "direct" = "staff",
) {
  const phone =
    phoneOverride ??
    `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  const result = await bookAppointmentForContext(clinic.staffCtx, {
    visitTypeId: clinic.visitTypeId,
    physicianId: clinic.physicianId,
    startsAt,
    patient: { name: "Pacient Reminder", phone },
    channel,
  });
  if (!("ok" in result) || !result.ok) throw new Error("seed booking failed");
  return { phone, appointmentId: result.appointmentId, startsAt };
}

const inDays = (days: number, hour: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setHours(hour, 0, 0, 0);
  return d;
};

const toMine = (sent: { to: string; body: string }[], phone: string) =>
  sent.filter((m) => m.to === phone);

describe("send-reminders (TASK-052, time-warped)", () => {
  it("T-24 then T-2 each fire exactly once; re-runs send nothing", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(2, 10)); // safely outside both windows now
    const { sent, transport } = collector();

    // Warp to 23h before start → T-24 fires once.
    const t24Now = new Date(appt.startsAt.getTime() - 23 * 3600_000);
    await sendDueReminders({ now: t24Now, transport });
    let mine = toMine(sent, appt.phone);
    expect(mine).toHaveLength(1);
    expect(mine[0].body).toContain("reamintim");
    expect(mine[0].body).toContain("Dr. Reminder");

    // Same warp again → idempotent, nothing new.
    await sendDueReminders({ now: t24Now, transport });
    expect(toMine(sent, appt.phone)).toHaveLength(1);

    // Warp to 1h before start → T-2 fires once, then never again.
    const t2Now = new Date(appt.startsAt.getTime() - 3600_000);
    await sendDueReminders({ now: t2Now, transport });
    mine = toMine(sent, appt.phone);
    expect(mine).toHaveLength(2);
    expect(mine[1].body).toContain("astăzi");
    await sendDueReminders({ now: t2Now, transport });
    expect(toMine(sent, appt.phone)).toHaveLength(2);

    // Both stamps are set on the row.
    const [row] = (await db1.execute(sql`
      select reminder_t24_sent_at, reminder_t2_sent_at
      from tier1.appointments where id = ${appt.appointmentId}
    `)) as unknown as {
      reminder_t24_sent_at: string | null;
      reminder_t2_sent_at: string | null;
    }[];
    expect(row.reminder_t24_sent_at).not.toBeNull();
    expect(row.reminder_t2_sent_at).not.toBeNull();
  });

  it("a booking already inside the 2h window gets ONLY the T-2 reminder", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(2, 14));
    const { sent, transport } = collector();

    // First-ever run happens 90 minutes before start.
    const now = new Date(appt.startsAt.getTime() - 90 * 60_000);
    await sendDueReminders({ now, transport });
    const mine = toMine(sent, appt.phone);
    expect(mine).toHaveLength(1);
    expect(mine[0].body).toContain("astăzi"); // T-2 copy, not "tomorrow"

    // The back-stamp means no later run can send the stale T-24.
    await sendDueReminders({ now, transport });
    expect(toMine(sent, appt.phone)).toHaveLength(1);
  });

  // Pacient sosit (spec #1, D7): the patient is already at the desk. Even
  // booked for later today, a «direct» appointment gets no reminder.
  it("a «direct» appointment (Venit direct) gets no reminder", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(2, 11), undefined, "direct");
    const { sent, transport } = collector();

    await sendDueReminders({ now: new Date(appt.startsAt.getTime() - 23 * 3600_000), transport });
    await sendDueReminders({ now: new Date(appt.startsAt.getTime() - 3600_000), transport });
    expect(toMine(sent, appt.phone)).toHaveLength(0);
  });

  it("sent reminders mirror into the patient's conversation thread", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(2, 9));
    const { transport } = collector();

    await sendDueReminders({
      now: new Date(appt.startsAt.getTime() - 20 * 3600_000),
      transport,
    });

    const thread = await runWithPracticeContext(clinic.staffCtx, async (tx) => {
      const rows = (await tx.execute(sql`
        select messages from tier2.conversations
        where patient_phone = ${appt.phone} and channel = 'whatsapp'
      `)) as unknown as { messages: { role: string; body: string }[] }[];
      return rows[0];
    });
    expect(thread.messages).toHaveLength(1);
    expect(thread.messages[0].role).toBe("agent");
    expect(thread.messages[0].body).toContain("reamintim");
  });

  it("a staff-typed national number is stored canonically and reminded at E.164", async () => {
    const clinic = await seedClinic();
    const national = `07${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const appt = await bookAt(clinic, inDays(2, 12), national);
    const { sent, transport } = collector();

    await sendDueReminders({
      now: new Date(appt.startsAt.getTime() - 20 * 3600_000),
      transport,
    });
    // Delivered to the E.164 spelling, not the national one.
    const mine = sent.filter((m) => m.to === `+4${national}`);
    expect(mine).toHaveLength(1);
    expect(sent.filter((m) => m.to === national)).toHaveLength(0);
  });

  it("a failed send reverts the stamp so the next run retries (no silent loss)", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(2, 15));
    const { sent, transport } = collector();
    let failures = 0;
    const flaky: OutboundTransport = async (input) => {
      if (input.to === appt.phone && failures === 0) {
        failures++;
        throw new Error("[twilio] send failed: HTTP 400");
      }
      return transport(input);
    };

    const now = new Date(appt.startsAt.getTime() - 20 * 3600_000);
    await sendDueReminders({ now, transport: flaky }); // fails → stamp reverted
    expect(toMine(sent, appt.phone)).toHaveLength(0);

    await sendDueReminders({ now, transport: flaky }); // retry succeeds
    expect(toMine(sent, appt.phone)).toHaveLength(1);

    await sendDueReminders({ now, transport: flaky }); // and only once
    expect(toMine(sent, appt.phone)).toHaveLength(1);
  });

  it("booking confirmation mirrors to the thread (no intake link when the visit type has none)", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(2, 11));
    const { sent, transport } = collector();

    const ok = await sendBookingConfirmation(
      {
        practiceId: clinic.practiceId,
        appointmentId: appt.appointmentId,
        patientPhone: appt.phone,
      },
      transport,
    );
    expect(ok).toBe(true);
    const mine = toMine(sent, appt.phone);
    expect(mine).toHaveLength(1);
    expect(mine[0].body).toContain("confirmată");
    // This clinic's visit type has no published intake form → no intake link
    // (TASK-056). The link path is covered in intake.test.ts + reception-messages.
    expect(mine[0].body).not.toContain("/intake/");
    expect(mine[0].body).toContain("Control cardiologie");
  });
});

// #52: a moved appointment is reminded again for its new time; a change of
// physician at the same time sends nothing twice.
describe("reminders after a reschedule (#52)", () => {
  it("a T-24 already sent, then the appointment moves two days: the T-24 goes out again for the new time", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(2, 10));
    const { sent, transport } = collector();

    await sendDueReminders({ now: new Date(appt.startsAt.getTime() - 23 * 3600_000), transport });
    expect(toMine(sent, appt.phone)).toHaveLength(1);

    const moved = new Date(appt.startsAt.getTime() + 2 * 86_400_000);
    expect(await rescheduleAppointmentForContext(clinic.staffCtx, { appointmentId: appt.appointmentId, startsAt: moved })).toEqual({ ok: true });

    await sendDueReminders({ now: new Date(moved.getTime() - 23 * 3600_000), transport });
    const mine = toMine(sent, appt.phone);
    expect(mine).toHaveLength(2);
    expect(mine[1].body).toContain("reamintim");
  });

  it("only the physician changes, same time: no reminder twice", async () => {
    const clinic = await seedClinic();
    const [other] = await db1
      .insert(members)
      .values({
        practiceId: clinic.practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Alt",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    const appt = await bookAt(clinic, inDays(2, 11));
    const { sent, transport } = collector();
    const t24 = new Date(appt.startsAt.getTime() - 23 * 3600_000);

    await sendDueReminders({ now: t24, transport });
    expect(toMine(sent, appt.phone)).toHaveLength(1);

    expect(
      await rescheduleAppointmentForContext(clinic.staffCtx, {
        appointmentId: appt.appointmentId,
        startsAt: appt.startsAt,
        physicianId: other.id,
      }),
    ).toEqual({ ok: true });

    await sendDueReminders({ now: t24, transport });
    expect(toMine(sent, appt.phone)).toHaveLength(1);
  });

  it("a confirmed appointment moved to a new time waits for a new confirmation; a physician change keeps it", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(3, 9));
    await db1.execute(sql`update tier1.appointments set status = 'confirmed' where id = ${appt.appointmentId}`);
    const statusNow = async () =>
      ((await db1.execute(sql`select status from tier1.appointments where id = ${appt.appointmentId}`)) as unknown as { status: string }[])[0]
        .status;

    // Same time, other physician: still confirmed.
    const [other] = await db1
      .insert(members)
      .values({ practiceId: clinic.practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Doi", specialty: "cardiologie" })
      .returning({ id: members.id });
    await rescheduleAppointmentForContext(clinic.staffCtx, { appointmentId: appt.appointmentId, startsAt: appt.startsAt, physicianId: other.id });
    expect(await statusNow()).toBe("confirmed");

    // New time: back to booked, the patient confirms the new time.
    await rescheduleAppointmentForContext(clinic.staffCtx, {
      appointmentId: appt.appointmentId,
      startsAt: new Date(appt.startsAt.getTime() + 86_400_000),
    });
    expect(await statusNow()).toBe("booked");
  });
});
