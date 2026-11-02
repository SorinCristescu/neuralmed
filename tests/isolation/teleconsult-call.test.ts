import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import { TELECONSULT_INFO_VERSION } from "@/features/telemedicine/info-text";
import {
  doctorCallAccess,
  endCall,
  ensureSession,
  markAdmitted,
  markPatientSeen,
  patientCallAccess,
  recordIncident,
  sendQuickMessage,
  verifyIdentity,
} from "@/features/telemedicine/server/call";
import { listTeleconsultLive } from "@/features/telemedicine/server/live";
import { recordAcceptance } from "@/features/telemedicine/server/portal";
import { passTestCall, testCallStatus } from "@/features/telemedicine/server/test-call";
import type { PracticeContext } from "@/lib/auth/context";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, practices, teleconsultSessions, visitTypes } from "@/lib/db/tier1/schema";

// The call's rules (#253), on the simulated provider (run without
// WHEREBY_API_KEY): the window, the acceptance, only the appointment's own
// doctor, the room made once, the milestones and the incidents.
// Run with DEMO_MODE=0 TELEMEDICINE_ENABLED=1 WHEREBY_API_KEY=.

const mail = () => `call.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email: string): PatientPortalContext => ({ clerkUserId: `user_call_${randomUUID().slice(0, 10)}`, email });

async function setup() {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_call_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Apel",
      specialty: "cardiologie",
      telemedicineEnabled: true,
      settings: { telemedicine: { contact: "0722", support: "office@neuralmed.io", confirmedAt: new Date().toISOString() } },
    })
    .returning({ id: practices.id });
  const mk = async (name: string) =>
    (
      await db1
        .insert(members)
        .values({
          practiceId: p.id,
          clerkUserId: `user_${randomUUID().slice(0, 12)}`,
          role: "physician",
          displayName: name,
          specialty: "cardiologie",
          teleconsultEnabled: true,
          teleconsultTestPassedAt: new Date(),
        })
        .returning({ id: members.id })
    )[0].id;
  const doc = await mk("Dr. Apel");
  const other = await mk("Dr. Altul");
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: doc, weekday, startTime: "00:00", endTime: "23:59", modality: "both" });
  }
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Video", specialty: "cardiologie", durationMin: 20, modality: "video", priceCents: 20000 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: doc, isAdmin: false, clinicalRole: "physician" };
  const otherCtx: PracticeContext = { ...ctx, memberId: other };
  const email = mail();
  const startsAt = new Date(Date.now() + 5 * 60_000); // inside the window (opens 10 min before)
  const booked = await bookAppointmentForContext(
    ctx,
    { visitTypeId: vt.id, physicianId: doc, startsAt, channel: "staff", patient: { name: "Ion Apel", phone: `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email } },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  return { practiceId: p.id, ctx, otherCtx, appointmentId: booked.appointmentId, patientId: booked.patientId, patient: account(email), startsAt };
}

describe("the Teleconsultație call (#253)", () => {
  it("lets the patient in only after the acceptance, inside the window", async () => {
    const s = await setup();
    expect(await patientCallAccess(s.patient, s.appointmentId)).toMatchObject({ ok: false, reason: "consent" });
    await recordAcceptance(s.patient, { appointmentId: s.appointmentId, patientId: s.patientId, infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: false });
    expect(await patientCallAccess(s.patient, s.appointmentId, new Date(s.startsAt.getTime() - 11 * 60_000))).toMatchObject({ ok: false, reason: "early" });
    const access = await patientCallAccess(s.patient, s.appointmentId);
    expect(access).toMatchObject({ ok: true, provider: "simulated", roomUrl: null, physicianName: "Dr. Apel" });
    expect(await patientCallAccess(account(mail()), s.appointmentId)).toMatchObject({ ok: false, reason: "not_found" });
  });

  it("only the appointment's own doctor enters; the room is made once", async () => {
    const s = await setup();
    expect(await doctorCallAccess(s.otherCtx, s.appointmentId)).toMatchObject({ ok: false, reason: "not_your_patient" });
    const first = await doctorCallAccess(s.ctx, s.appointmentId);
    expect(first).toMatchObject({ ok: true, provider: "simulated", hostRoomUrl: null });
    const [appt] = await db1.select().from(appointments).where(eq(appointments.id, s.appointmentId));
    const a = await ensureSession(appt);
    const b = await ensureSession(appt);
    expect(a.createdAt.getTime()).toBe(b.createdAt.getTime());
    expect(a.doctorJoinedAt).not.toBeNull();
  });

  it("records the waiting patient, the admission, the identity, an incident, and the end", async () => {
    const s = await setup();
    await recordAcceptance(s.patient, { appointmentId: s.appointmentId, patientId: s.patientId, infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: true });
    await patientCallAccess(s.patient, s.appointmentId);
    expect(await markPatientSeen(s.patient, s.appointmentId)).toEqual({ message: null });
    expect(await markAdmitted(s.otherCtx, s.appointmentId)).toMatchObject({ ok: false });
    expect(await markAdmitted(s.ctx, s.appointmentId)).toEqual({ ok: true });
    expect(await verifyIdentity(s.ctx, s.appointmentId)).toEqual({ ok: true });
    await recordIncident(s.appointmentId, { kind: "reconnecting", side: "patient" });
    await recordIncident(s.appointmentId, { kind: "made-up", side: "patient" });
    expect(await endCall(s.ctx, s.appointmentId)).toEqual({ ok: true });
    const [row] = await db1.select().from(teleconsultSessions).where(eq(teleconsultSessions.appointmentId, s.appointmentId));
    expect(row.patientArrivedAt).not.toBeNull();
    expect(row.admittedAt).not.toBeNull();
    expect(row.identityVerifiedBy).toBe(s.ctx.memberId);
    expect(row.endedAt).not.toBeNull();
    expect(row.incidents).toEqual([expect.objectContaining({ kind: "reconnecting", side: "patient" })]);
    // After the end, nobody re-enters and nothing more is recorded.
    expect(await patientCallAccess(s.patient, s.appointmentId)).toMatchObject({ ok: false, reason: "ended" });
    expect(await doctorCallAccess(s.ctx, s.appointmentId)).toMatchObject({ ok: false, reason: "ended" });
    expect(await markPatientSeen(s.patient, s.appointmentId)).toBeNull();
  });

  it("shows the live state: the doctor sees their own, the Recepție the state only (5.4b)", async () => {
    const s = await setup();
    const reception: PracticeContext = { ...s.ctx, memberId: randomUUID(), clinicalRole: "receptionist" };
    const before = await listTeleconsultLive(s.ctx);
    expect(before).toEqual([expect.objectContaining({ appointmentId: s.appointmentId, mine: true, state: null })]);
    await recordAcceptance(s.patient, { appointmentId: s.appointmentId, patientId: s.patientId, infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: false });
    await patientCallAccess(s.patient, s.appointmentId);
    await markPatientSeen(s.patient, s.appointmentId);
    const [mine] = await listTeleconsultLive(s.ctx);
    expect(mine).toMatchObject({ state: "waiting", mine: true });
    expect(mine.waitingSince).not.toBeNull();
    expect(await listTeleconsultLive(s.otherCtx)).toEqual([]);
    expect(await listTeleconsultLive(reception)).toEqual([expect.objectContaining({ appointmentId: s.appointmentId, mine: false, state: "waiting" })]);
    await markAdmitted(s.ctx, s.appointmentId);
    expect((await listTeleconsultLive(reception))[0].state).toBe("in_call");
  });

  it("carries the doctor's quick message to the waiting patient (Q-C5)", async () => {
    const s = await setup();
    await recordAcceptance(s.patient, { appointmentId: s.appointmentId, patientId: s.patientId, infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: false });
    await patientCallAccess(s.patient, s.appointmentId);
    expect(await sendQuickMessage(s.otherCtx, s.appointmentId, "late5")).toMatchObject({ ok: false });
    expect(await sendQuickMessage(s.ctx, s.appointmentId, "Vino repede")).toMatchObject({ ok: false });
    expect(await sendQuickMessage(s.ctx, s.appointmentId, "late5")).toEqual({ ok: true });
    expect(await markPatientSeen(s.patient, s.appointmentId)).toMatchObject({ message: "Întârzii 5 minute." });
  });

  it("marks the doctor ready after the test call (Q-A7)", async () => {
    const s = await setup();
    await db1.update(members).set({ teleconsultTestPassedAt: null }).where(eq(members.id, s.ctx.memberId));
    expect(await testCallStatus(s.ctx)).toMatchObject({ passedAt: null, practiceEnabled: true });
    expect(await passTestCall({ ...s.ctx, clinicalRole: "receptionist" })).toMatchObject({ ok: false });
    expect(await passTestCall(s.ctx)).toEqual({ ok: true });
    expect((await testCallStatus(s.ctx)).passedAt).not.toBeNull();
    await db1.update(practices).set({ telemedicineEnabled: false }).where(eq(practices.id, s.practiceId));
    expect(await passTestCall(s.ctx)).toMatchObject({ ok: false });
  });
});
