import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import type { PatientEmail, PatientEmailSender } from "@/features/notifications/server/patient-email";
import { bookFromPortal, portalBookingOptions, portalBookingSlots } from "@/features/portal/server/booking";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import { TELECONSULT_INFO_VERSION } from "@/features/telemedicine/info-text";
import { fillIdentity, getAcceptance, recordAcceptance } from "@/features/telemedicine/server/portal";
import { setTeleconsultSpecialtySwitch } from "@/features/telemedicine/server/specialties";
import type { PracticeContext } from "@/lib/auth/context";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Telemedicina, the video booking (#252). A Teleconsultație shows in the
// portal only where the cabinet turned it on and confirmed its texts, with a
// ready doctor; the patient gives the CNP once, accepts the HG 1133
// information (and decides on the scribe) before booking. The cabinet books
// one from the calendar too; the phone AI cannot.
// Run with TELEMEDICINE_ENABLED=1 (or in the demo).

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const mail = () => `tele.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email: string): PatientPortalContext => ({ clerkUserId: `user_tb_${randomUUID().slice(0, 12)}`, email });
const VALID_CNP = "1850101410014"; // 1 Jan 1985, checksum valid

function at(daysAhead: number, hourUtc = 8): Date {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
}

async function cabinet(opts: { ready: boolean; texts: boolean }) {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_tb_${randomUUID().slice(0, 12)}`,
      name: "CardioVita Tele",
      specialty: "cardiologie",
      telemedicineEnabled: true,
      settings: opts.texts
        ? { telemedicine: { contact: "0722 000 000", support: "office@neuralmed.io", confirmedAt: new Date().toISOString() } }
        : {},
    })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Video",
      specialty: "cardiologie",
      teleconsultEnabled: true,
      teleconsultTestPassedAt: opts.ready ? new Date() : null,
    })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: doc.id, weekday, startTime: "07:00", endTime: "19:00", modality: "both" });
  }
  const [video] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consultație video", specialty: "cardiologie", durationMin: 20, modality: "video", priceCents: 25000 })
    .returning({ id: visitTypes.id });
  const [office] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Prima consultație", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: doc.id, isAdmin: true, clinicalRole: "physician" };
  return { ctx, physicianId: doc.id, video: video.id, office: office.id };
}
type Cabinet = Awaited<ReturnType<typeof cabinet>>;

async function patientAt(c: Cabinet, email: string) {
  const booked = await bookAppointmentForContext(
    c.ctx,
    { visitTypeId: c.office, physicianId: c.physicianId, startsAt: at(20, 14), channel: "staff", patient: { name: "Ana Pop", phone: phone(), email } },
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

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });

afterAll(async () => {
  await setTeleconsultSpecialtySwitch("cardiologie", "inPersonFirst", false, "test");
  await admin.end();
});

describe("Teleconsultație booking (#252)", () => {
  it("offers the video type only with a ready doctor and the cabinet's confirmed texts", async () => {
    const notReady = await cabinet({ ready: false, texts: true });
    const noTexts = await cabinet({ ready: true, texts: false });
    const ready = await cabinet({ ready: true, texts: true });
    const email = mail();
    for (const c of [notReady, noTexts, ready]) await patientAt(c, email);
    const options = await portalBookingOptions(account(email));
    const practicesSeen = options[0].practices;
    const videoAt = (c: Cabinet) =>
      practicesSeen.find((p) => p.id === c.ctx.practiceId)?.visitTypes.find((t) => t.id === c.video);
    expect(videoAt(notReady)).toBeUndefined();
    expect(videoAt(noTexts)).toBeUndefined();
    expect(videoAt(ready)).toMatchObject({ modality: "video", priceCents: 25000, physicians: [{ id: ready.physicianId }] });
    expect(practicesSeen.find((p) => p.id === ready.ctx.practiceId)?.teleconsult).toEqual({ contact: "0722 000 000", support: "office@neuralmed.io" });
    expect(options[0].needsCnp).toBe(true);
  });

  it("asks for the CNP, then the acceptance, then books a Teleconsultație with its confirmation", async () => {
    const c = await cabinet({ ready: true, texts: true });
    const email = mail();
    const patientId = await patientAt(c, email);
    const ctx = account(email);
    const choice = { patientId, practiceId: c.ctx.practiceId, visitTypeId: c.video, physicianId: c.physicianId };
    const free = await portalBookingSlots(ctx, choice);
    if (!free.ok) throw new Error("no hours");
    const hour = free.slots.find((s) => s.startsAt.getTime() >= at(3).getTime())!.startsAt.toISOString();
    const accepted = { infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: true };

    expect(await bookFromPortal(ctx, { ...choice, startsAt: hour, acceptance: accepted })).toEqual({ ok: false, reason: "identity" });
    expect(await fillIdentity(ctx, { patientId, cnp: "1234567890123" })).toMatchObject({ ok: false });
    expect(await fillIdentity(ctx, { patientId, cnp: VALID_CNP })).toEqual({ ok: true });
    expect(await bookFromPortal(ctx, { ...choice, startsAt: hour })).toEqual({ ok: false, reason: "consent" });

    const box = mailbox();
    const booked = await bookFromPortal(ctx, { ...choice, startsAt: hour, acceptance: accepted }, new Date(), { email: box.email });
    if (!booked.ok) throw new Error(JSON.stringify(booked));
    const [row] = await db1.select().from(appointments).where(eq(appointments.id, booked.appointmentId));
    expect(row).toMatchObject({ modality: "video", channel: "portal" });
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0].subject).toMatch(/^Teleconsultație confirmată/);
    expect(box.sent[0].html).toContain("Deschideți în portal");
    expect(await getAcceptance(ctx, { appointmentId: booked.appointmentId, patientId })).toMatchObject({
      infoVersion: TELECONSULT_INFO_VERSION,
      scribeConsent: true,
    });
    // The CNP filled only blanks, and the birth date came from it; a second
    // CNP does not overwrite the first.
    expect(await fillIdentity(ctx, { patientId, cnp: "2900215410011" })).toMatchObject({ ok: expect.any(Boolean) });
    const [rec] = await admin`select cnp, date_of_birth::text as dob from tier2.patients where id = ${patientId}`;
    expect({ cnp: rec.cnp, dob: rec.dob }).toEqual({ cnp: VALID_CNP, dob: "1985-01-01" });
  });

  it("the cabinet books one from the calendar and the e-mail asks for the acceptance; the phone AI cannot", async () => {
    const c = await cabinet({ ready: true, texts: true });
    const email = mail();
    const patientId = await patientAt(c, email);
    const box = mailbox();
    const staff = await bookAppointmentForContext(
      c.ctx,
      { visitTypeId: c.video, physicianId: c.physicianId, startsAt: at(4, 9), channel: "staff", patient: { patientId } },
      { email: box.email },
    );
    if (!staff.ok) throw new Error(JSON.stringify(staff));
    expect(box.sent[0].html).toContain("Citiți și acceptați în portal");
    const phoneAi = await bookAppointmentForContext(
      c.ctx,
      { visitTypeId: c.video, physicianId: c.physicianId, startsAt: at(5, 9), channel: "phone_ai", patient: { patientId } },
      { email: box.email },
    );
    expect(phoneAi).toMatchObject({ ok: false, error: { code: "VALIDATION" } });

    // The patient accepts in the portal; another account cannot.
    expect(
      await recordAcceptance(account(mail()), { appointmentId: staff.appointmentId, patientId, infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: false }),
    ).toMatchObject({ ok: false });
    const ctx = account(email);
    expect(
      await recordAcceptance(ctx, { appointmentId: staff.appointmentId, patientId, infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: false }),
    ).toEqual({ ok: true });
    expect((await getAcceptance(ctx, { appointmentId: staff.appointmentId, patientId }))?.scribeConsent).toBe(false);
  });

  it("refuses a doctor who is not ready, even from the calendar", async () => {
    const c = await cabinet({ ready: false, texts: true });
    const email = mail();
    const patientId = await patientAt(c, email);
    const r = await bookAppointmentForContext(
      c.ctx,
      { visitTypeId: c.video, physicianId: c.physicianId, startsAt: at(4, 10), channel: "staff", patient: { patientId } },
      { email: async () => true },
    );
    expect(r).toMatchObject({ ok: false, error: { code: "VALIDATION", message: "Medicul nu oferă încă teleconsultații." } });
  });

  it("under «first consultation in the cabinet», a new patient does not see the video type", async () => {
    const c = await cabinet({ ready: true, texts: true });
    const email = mail();
    await patientAt(c, email);
    await setTeleconsultSpecialtySwitch("cardiologie", "inPersonFirst", true, "test");
    try {
      const options = await portalBookingOptions(account(email));
      const seen = options[0]?.practices.find((p) => p.id === c.ctx.practiceId)?.visitTypes.find((t) => t.id === c.video);
      expect(seen).toBeUndefined();
    } finally {
      await setTeleconsultSpecialtySwitch("cardiologie", "inPersonFirst", false, "test");
    }
  });
});
