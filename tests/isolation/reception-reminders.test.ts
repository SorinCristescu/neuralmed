import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { PatientEmail, PatientEmailSender } from "@/features/notifications/server/patient-email";
import { resolveInvitation } from "@/features/onboarding/server/invitation";
import {
  sendBookingConfirmation,
  type OutboundTransport,
} from "@/features/reception/server/messages";
import { bookAppointmentForContext, rescheduleAppointmentForContext } from "@/features/schedule/server/appointments";
import { sendDueReminders } from "@/inngest/send-reminders";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// Ticket #73 (spec #65, CI-blocking, live DB): the memento is ONE e-mail per
// Programare, 24 h before, at every Cabinet (with or without WhatsApp), to
// every Pacient with an e-mail. The forms reminder is folded into it: the
// forms appear only while some are missing. There is no T-2h memento any
// more. A move to a new time resets the memento (#52), a change of Medic at
// the same time does not.
//
// The time and the mailbox are injected: sendDueReminders({ now, email }).
// The DB is shared across test files, so every assertion is scoped to this
// test's own recipient address.

function mailbox() {
  const sent: PatientEmail[] = [];
  const send: PatientEmailSender = async (email) => {
    sent.push(email);
    return true;
  };
  const to = (address: string) => sent.filter((m) => m.to === address);
  return { sent, send, to };
}

/** The booking's own confirmation e-mail goes here, out of the way. */
const confirmations = mailbox();

const CONSENT_SCHEMA = {
  title: "Consimțământ",
  locale: "ro",
  fields: [{ key: "acord", label: "Sunt de acord", type: "checkbox", required: true, legalCore: true }],
};

async function seedClinic(opts: { whatsapp?: boolean; settings?: Record<string, unknown> } = {}) {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_rem_${suffix}`,
      name: "Cabinet Reminders",
      specialty: "cardiologie",
      addressLine: "Str. Lalelelor 4",
      city: "București",
      contactPhone: "+40 21 300 1000",
      settings: opts.settings ?? {},
    })
    .returning({ id: practices.id });
  if (opts.whatsapp) {
    await db1.insert(cabinetTelephony).values({
      practiceId: practice.id,
      realPhone: "+40212000000",
      twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
      whatsappSenderId: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
      forwardingVerified: true,
      aiReceptionEnabled: true,
    });
  }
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

type Clinic = Awaited<ReturnType<typeof seedClinic>>;

/** The cabinet adopts a starter consent, so a booking is assigned a form to fill in at home. */
async function adoptConsent(clinic: Clinic) {
  const [tpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId: clinic.practiceId,
      kind: "consent",
      name: "Consimțământ contact",
      status: "active",
      currentVersion: 1,
      source: "starter_template",
      sourceStarterKey: "consent_gdpr_contact",
      sourceVersion: 1,
      lockedFieldKeys: ["acord"],
    })
    .returning({ id: formTemplates.id });
  await db1.insert(formTemplateVersions).values({ templateId: tpl.id, version: 1, schema: CONSENT_SCHEMA, publishedAt: new Date() });
}

const address = () => `pacient.${randomUUID().slice(0, 8)}@gmail.com`;
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

async function bookAt(
  clinic: Clinic,
  startsAt: Date,
  opts: { email?: string | null; channel?: "staff" | "direct" } = {},
) {
  const email = opts.email === undefined ? address() : opts.email;
  const result = await bookAppointmentForContext(
    clinic.staffCtx,
    {
      visitTypeId: clinic.visitTypeId,
      physicianId: clinic.physicianId,
      startsAt,
      patient: { name: "Pacient Reminder", phone: phone(), ...(email ? { email } : {}) },
      channel: opts.channel ?? "staff",
    },
    { email: confirmations.send },
  );
  if (!("ok" in result) || !result.ok) throw new Error(`seed booking failed: ${JSON.stringify(result)}`);
  return { email: email ?? "", appointmentId: result.appointmentId, startsAt };
}

const inDays = (days: number, hour: number) => {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const before = (d: Date, hours: number) => new Date(d.getTime() - hours * 3600_000);

async function stamps(appointmentId: string) {
  const [row] = (await db1.execute(sql`
    select reminder_t24_sent_at, reminder_t2_sent_at from tier1.appointments where id = ${appointmentId}
  `)) as unknown as { reminder_t24_sent_at: string | null; reminder_t2_sent_at: string | null }[];
  return row;
}

describe("the memento, 24 h before, by e-mail (ticket #73)", () => {
  it("goes out once, at a Cabinet without WhatsApp, 24 h before; re-runs send nothing", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(3, 10));
    const box = mailbox();

    // Two days before: not yet.
    await sendDueReminders({ now: before(appt.startsAt, 48), email: box.send });
    expect(box.to(appt.email)).toHaveLength(0);

    const t24 = before(appt.startsAt, 23);
    await sendDueReminders({ now: t24, email: box.send });
    const mine = box.to(appt.email);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "appointment_reminder", practiceId: clinic.practiceId });
    expect(mine[0].subject).toMatch(/^Memento: .*, la Cabinet Reminders$/);
    expect(mine[0].html).toContain("Dr. Reminder");
    expect(mine[0].html).toContain("Control cardiologie");
    expect(mine[0].html).toContain("Str. Lalelelor 4, București");

    await sendDueReminders({ now: t24, email: box.send });
    expect(box.to(appt.email)).toHaveLength(1);
    expect((await stamps(appt.appointmentId)).reminder_t24_sent_at).not.toBeNull();
  });

  it("goes out at a Cabinet with WhatsApp too, by e-mail only", async () => {
    const clinic = await seedClinic({ whatsapp: true });
    const appt = await bookAt(clinic, inDays(3, 11));
    const box = mailbox();
    await sendDueReminders({ now: before(appt.startsAt, 23), email: box.send });
    expect(box.to(appt.email)).toHaveLength(1);
  });

  it("there is no T-2h memento: nothing more an hour before, and its stamp is never written", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(3, 12));
    const box = mailbox();

    await sendDueReminders({ now: before(appt.startsAt, 23), email: box.send });
    await sendDueReminders({ now: before(appt.startsAt, 1), email: box.send });
    expect(box.to(appt.email)).toHaveLength(1);
    expect((await stamps(appt.appointmentId)).reminder_t2_sent_at).toBeNull();
  });

  it("links to the Programare's page, to confirm or cancel", async () => {
    const prev = process.env.APP_URL;
    process.env.APP_URL = "https://app.neuralmed.test";
    try {
      const clinic = await seedClinic();
      const appt = await bookAt(clinic, inDays(3, 13));
      const box = mailbox();
      await sendDueReminders({ now: before(appt.startsAt, 23), email: box.send });
      const [m] = box.to(appt.email);
      expect(m.html).toMatch(/<a href="https:\/\/app\.neuralmed\.test\/programare\/[^"]+"/);
      expect(m.html).toContain("Confirmați prezența sau anulați");
    } finally {
      if (prev === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prev;
    }
  });

  it("a Pacient without an e-mail gets nothing, and the run does not fail", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(3, 14), { email: null });
    const box = mailbox();
    await sendDueReminders({ now: before(appt.startsAt, 23), email: box.send });
    expect(box.sent.filter((m) => m.practiceId === clinic.practiceId)).toHaveLength(0);
  });

  it("Venit direct and the reception test cabinet get no memento", async () => {
    const clinic = await seedClinic();
    const direct = await bookAt(clinic, inDays(3, 15), { channel: "direct" });
    const lab = await seedClinic({ settings: { receptionTest: true } });
    const labAppt = await bookAt(lab, inDays(3, 15));
    const box = mailbox();
    await sendDueReminders({ now: before(direct.startsAt, 23), email: box.send });
    expect(box.to(direct.email)).toHaveLength(0);
    expect(box.to(labAppt.email)).toHaveLength(0);
  });

  it("a Programare booked inside the last 24 h gets no memento: its confirmation just went", async () => {
    const clinic = await seedClinic();
    const soon = new Date(Date.now() + 20 * 3600_000);
    soon.setMinutes(0, 0, 0);
    const appt = await bookAt(clinic, soon);
    const box = mailbox();
    await sendDueReminders({ now: new Date(), email: box.send });
    expect(box.to(appt.email)).toHaveLength(0);
  });

  it("a failed send is not retried: one memento per Programare", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(3, 16));
    let calls = 0;
    const failing: PatientEmailSender = async (m) => {
      if (m.to === appt.email) calls++;
      return false;
    };
    const now = before(appt.startsAt, 23);
    await sendDueReminders({ now, email: failing });
    await sendDueReminders({ now, email: failing });
    expect(calls).toBe(1);
  });
});

describe("the forms, folded into the memento (ticket #73)", () => {
  async function bookWithSentInvitation(clinic: Clinic, startsAt: Date) {
    const appt = await bookAt(clinic, startsAt);
    // The invitation already went out (the dispatcher's job): sent, by e-mail.
    const [inv] = (await runWithAuditedSystemContext(
      clinic.practiceId,
      { action: "invitation.write", resourceTable: "tier2.patient_invitation" },
      (tx) =>
        tx.execute(sql`
          update tier2.patient_invitation
          set email = ${appt.email}, channels = '{email}', status = 'sent', sent_at = now()
          where appointment_ref = ${appt.appointmentId}
          returning id
        `),
    )) as unknown as { id: string }[];
    if (!inv) throw new Error("no invitation was minted for the booking");
    return { ...appt, invitationId: inv.id };
  }

  it("forms still missing: ONE e-mail, the memento, listing them with a fresh link", async () => {
    const clinic = await seedClinic();
    await adoptConsent(clinic);
    const appt = await bookWithSentInvitation(clinic, inDays(3, 9));
    const box = mailbox();

    await sendDueReminders({ now: before(appt.startsAt, 23), email: box.send });
    const mine = box.to(appt.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].kind).toBe("appointment_reminder");
    expect(mine[0].html).toContain("Formulare de completat");
    expect(mine[0].html).toContain("Consimțământ");
    const key = /\/f\/(\S+)/.exec(mine[0].text)?.[1];
    expect(key).toBeTruthy();
    expect("reason" in (await resolveInvitation(key!))).toBe(false);
  });

  it("every form filled in: the memento says nothing about forms", async () => {
    const clinic = await seedClinic();
    await adoptConsent(clinic);
    const appt = await bookWithSentInvitation(clinic, inDays(3, 10));
    await runWithAuditedSystemContext(
      clinic.practiceId,
      { action: "form_assignment.write", resourceTable: "tier2.form_assignment" },
      (tx) =>
        tx.execute(sql`
          update tier2.form_assignment
          set status = 'completed', completed_at = now(), completed_by = 'patient', channel = 'link'
          where appointment_ref = ${appt.appointmentId}
        `),
    );
    const box = mailbox();
    await sendDueReminders({ now: before(appt.startsAt, 23), email: box.send });
    const mine = box.to(appt.email);
    expect(mine).toHaveLength(1);
    expect(mine[0].html).not.toContain("Formulare de completat");
    expect(mine[0].text).not.toContain("/f/");
  });
});

// #52: a moved appointment is reminded again for its new time; a change of
// physician at the same time sends nothing twice.
describe("the memento after a move (#52)", () => {
  it("a memento already sent, then the Programare moves two days: it goes out again for the new time", async () => {
    const clinic = await seedClinic();
    const appt = await bookAt(clinic, inDays(3, 10));
    const box = mailbox();

    await sendDueReminders({ now: before(appt.startsAt, 23), email: box.send });
    expect(box.to(appt.email)).toHaveLength(1);

    const moved = new Date(appt.startsAt.getTime() + 2 * 86_400_000);
    expect(await rescheduleAppointmentForContext(clinic.staffCtx, { appointmentId: appt.appointmentId, startsAt: moved })).toEqual({ ok: true });
    expect((await stamps(appt.appointmentId)).reminder_t24_sent_at).toBeNull();

    await sendDueReminders({ now: before(moved, 23), email: box.send });
    expect(box.to(appt.email)).toHaveLength(2);
  });

  it("only the physician changes, same time: no memento twice", async () => {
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
    const appt = await bookAt(clinic, inDays(3, 11));
    const box = mailbox();
    const t24 = before(appt.startsAt, 23);

    await sendDueReminders({ now: t24, email: box.send });
    expect(box.to(appt.email)).toHaveLength(1);

    expect(
      await rescheduleAppointmentForContext(clinic.staffCtx, {
        appointmentId: appt.appointmentId,
        startsAt: appt.startsAt,
        physicianId: other.id,
      }),
    ).toEqual({ ok: true });

    await sendDueReminders({ now: t24, email: box.send });
    expect(box.to(appt.email)).toHaveLength(1);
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

describe("booking confirmation on WhatsApp (reception)", () => {
  it("mirrors to the thread (no intake link when the visit type has none)", async () => {
    const clinic = await seedClinic({ whatsapp: true });
    const patientPhone = phone();
    const appt = await bookAppointmentForContext(
      clinic.staffCtx,
      {
        visitTypeId: clinic.visitTypeId,
        physicianId: clinic.physicianId,
        startsAt: inDays(2, 11),
        patient: { name: "Pacient Reminder", phone: patientPhone },
        channel: "staff",
      },
      { email: confirmations.send },
    );
    if (!("ok" in appt) || !appt.ok) throw new Error("seed booking failed");
    const sent: { to: string; body: string }[] = [];
    const transport: OutboundTransport = async (input) => {
      sent.push(input);
      return { sid: `SMfake${sent.length}` };
    };

    const ok = await sendBookingConfirmation(
      { practiceId: clinic.practiceId, appointmentId: appt.appointmentId, patientPhone },
      transport,
    );
    expect(ok).toBe(true);
    const mine = sent.filter((m) => m.to === patientPhone);
    expect(mine).toHaveLength(1);
    expect(mine[0].body).toContain("confirmată");
    // This clinic's visit type has no published intake form → no intake link
    // (TASK-056). The link path is covered in intake.test.ts + reception-messages.
    expect(mine[0].body).not.toContain("/intake/");
    expect(mine[0].body).toContain("Control cardiologie");
  });
});
