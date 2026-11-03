import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import { TELECONSULT_INFO_VERSION } from "@/features/telemedicine/info-text";
import {
  doctorCallAccess,
  ensureSession,
  markAdmitted,
  markPatientSeen,
  patientCallAccess,
  recordIncident,
  sendQuickMessage,
  verifyIdentity,
} from "@/features/telemedicine/server/call";
import { markNoShows } from "@/features/schedule/server/no-show";
import { closeTeleconsult, moveTeleconsult } from "@/features/telemedicine/server/close";
import { markDoctorAbsent } from "@/features/telemedicine/server/doctor-absent";
import { CHAT_BUCKET, chatHead, prepareChatUploads, readChat, sendChat } from "@/features/telemedicine/server/chat";
import { storageAdmin } from "@/lib/storage/client";
import {
  answerReport,
  cabinetReport,
  callQuality,
  decideReport,
  myReportState,
  reportNotHeld,
  reportsAwaitingCabinet,
} from "@/features/telemedicine/server/reports";
import { listTeleconsultLive } from "@/features/telemedicine/server/live";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { sql } from "drizzle-orm";
import { recordAcceptance, setScribeConsent } from "@/features/telemedicine/server/portal";
import { startTeleconsultScribe } from "@/features/telemedicine/server/scribe";
import { passTestCall, testCallStatus } from "@/features/telemedicine/server/test-call";
import type { PracticeContext } from "@/lib/auth/context";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  memberAvailability,
  members,
  practices,
  teleconsultOutcomes,
  teleconsultSessions,
  visitTypes,
} from "@/lib/db/tier1/schema";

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
    expect(await closeTeleconsult(s.ctx, s.appointmentId, { outcome: "completed" })).toEqual({ ok: true });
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

  // ── After the call (#256) ──────────────────────────────────────────────
  const journals = (ctx: PracticeContext, appointmentId: string) =>
    runWithAuditedPracticeContext(ctx, { action: "teleconsult_journal.read" }, async (tx) =>
      (await tx.execute(sql`select outcome, journal from tier2.teleconsult_journals where appointment_id = ${appointmentId} order by created_at`)) as unknown as {
        outcome: string;
        journal: { patientName: string; identityVerifiedAt: string | null; incidents: unknown[] };
      }[],
    );
  const statusOf = async (id: string) => (await db1.select({ s: appointments.status }).from(appointments).where(eq(appointments.id, id)))[0].s;
  async function inCall() {
    const s = await setup();
    await recordAcceptance(s.patient, { appointmentId: s.appointmentId, patientId: s.patientId, infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: false });
    await patientCallAccess(s.patient, s.appointmentId);
    await doctorCallAccess(s.ctx, s.appointmentId);
    return s;
  }

  it("closes normally: the outcome once, the journal in the Fișa, the appointment held, the call over", async () => {
    const s = await inCall();
    await markAdmitted(s.ctx, s.appointmentId);
    await verifyIdentity(s.ctx, s.appointmentId);
    await recordIncident(s.appointmentId, { kind: "reconnecting", side: "doctor" });
    expect(await closeTeleconsult(s.otherCtx, s.appointmentId, { outcome: "completed" })).toMatchObject({ ok: false });
    expect(await closeTeleconsult(s.ctx, s.appointmentId, { outcome: "completed" })).toEqual({ ok: true });
    expect(await closeTeleconsult(s.ctx, s.appointmentId, { outcome: "technical" })).toMatchObject({ ok: false, message: "Teleconsultația e deja închisă." });
    const [o] = await db1.select().from(teleconsultOutcomes).where(eq(teleconsultOutcomes.appointmentId, s.appointmentId));
    expect(o).toMatchObject({ outcome: "completed", decidedBy: s.ctx.memberId });
    const [j] = await journals(s.ctx, s.appointmentId);
    expect(j.outcome).toBe("completed");
    expect(j.journal).toMatchObject({ patientName: "Ion Apel" });
    expect(j.journal.identityVerifiedAt).not.toBeNull();
    expect(j.journal.incidents).toHaveLength(1);
    expect(await statusOf(s.appointmentId)).toBe("completed");
    expect(await doctorCallAccess(s.ctx, s.appointmentId)).toMatchObject({ ok: false, reason: "ended" });
  });

  it("marks «Pacientul nu a venit» only 10 minutes after the start, and only before admission (Q-B10)", async () => {
    const s = await inCall();
    expect(await closeTeleconsult(s.ctx, s.appointmentId, { outcome: "patient_absent" })).toMatchObject({ ok: false });
    const later = new Date(s.startsAt.getTime() + 11 * 60_000);
    const sent: { kind: string; subject: string }[] = [];
    const email = async (m: { kind: string; subject: string }) => (sent.push(m), true);
    expect(await closeTeleconsult(s.ctx, s.appointmentId, { outcome: "patient_absent" }, later, { email })).toEqual({ ok: true });
    expect(sent).toEqual([expect.objectContaining({ kind: "teleconsult_not_held", subject: expect.stringContaining("a fost ratată") })]);
    expect(await statusOf(s.appointmentId)).toBe("no_show");
  });

  it("moves: the journal of the hour that did not happen, and a new room at the next entry", async () => {
    const s = await inCall();
    const moved = await moveTeleconsult(s.ctx, s.appointmentId);
    expect(moved).toMatchObject({ ok: true, href: expect.stringContaining(`appointment=${s.appointmentId}`) });
    expect(await db1.select().from(teleconsultSessions).where(eq(teleconsultSessions.appointmentId, s.appointmentId))).toEqual([]);
    expect((await journals(s.ctx, s.appointmentId)).map((j) => j.outcome)).toEqual(["moved"]);
    expect(await doctorCallAccess(s.ctx, s.appointmentId)).toMatchObject({ ok: true });
  });

  it("ends a Teleconsultație whose doctor never came in, 15 minutes after the start, once", async () => {
    const s = await setup();
    const sent: { kind: string; subject: string }[] = [];
    const scope = { practiceIds: [s.practiceId], email: async (m: { kind: string; subject: string }) => (sent.push(m), true) };
    expect(await markDoctorAbsent(new Date(s.startsAt.getTime() + 14 * 60_000), scope)).toEqual([]);
    const at = new Date(s.startsAt.getTime() + 16 * 60_000);
    expect(await markDoctorAbsent(at, scope)).toEqual([{ appointmentId: s.appointmentId, practiceId: s.practiceId }]);
    expect(await markDoctorAbsent(at, scope)).toEqual([]);
    expect(await statusOf(s.appointmentId)).toBe("cancelled");
    expect(sent).toEqual([expect.objectContaining({ kind: "teleconsult_not_held", subject: expect.stringContaining("nu a avut loc") })]);
    // The doctor who came in is never marked absent.
    const t = await inCall();
    expect(await markDoctorAbsent(new Date(t.startsAt.getTime() + 16 * 60_000), { practiceIds: [t.practiceId] })).toEqual([]);
  });

  it("leaves a Teleconsultație to its call: no «Neprezentat» before the window shuts", async () => {
    const s = await setup();
    const scope = { practiceIds: [s.practiceId] };
    await markNoShows(new Date(s.startsAt.getTime() + 60_000), scope);
    expect(await statusOf(s.appointmentId)).toBe("booked");
    await markNoShows(new Date(s.startsAt.getTime() + 51 * 60_000), scope); // 20 min + 30 min window + 1
    expect(await statusOf(s.appointmentId)).toBe("no_show");
  });

  // ── «Nu s-a ținut» (#256, 5.7b) ─────────────────────────────────────────
  it("lets the patient say «Nu s-a ținut» once, within 24 h of a held one; the cabinet answers, the Platform decides", async () => {
    const s = await inCall();
    await markAdmitted(s.ctx, s.appointmentId);
    expect(await reportNotHeld(s.patient, s.appointmentId, { reason: "not_held" })).toMatchObject({ ok: false }); // not closed yet
    await closeTeleconsult(s.ctx, s.appointmentId, { outcome: "completed" });
    expect(await myReportState(s.patient, s.appointmentId)).toEqual({ canReport: true, report: null });
    expect(await reportNotHeld(s.patient, s.appointmentId, { reason: "made-up" })).toMatchObject({ ok: false });
    const late = new Date(Date.now() + 25 * 3_600_000);
    expect(await reportNotHeld(s.patient, s.appointmentId, { reason: "cut_short" }, late)).toMatchObject({ ok: false });
    expect(await reportNotHeld(s.patient, s.appointmentId, { reason: "cut_short", note: "  S-a închis după 2 minute.  " })).toEqual({ ok: true });
    expect(await reportNotHeld(s.patient, s.appointmentId, { reason: "not_held" })).toMatchObject({ ok: false });

    // The cabinet: the appointment's doctor (or the Admin), nobody else.
    expect(await reportsAwaitingCabinet(s.ctx)).toEqual([expect.objectContaining({ appointmentId: s.appointmentId })]);
    expect(await reportsAwaitingCabinet(s.otherCtx)).toEqual([]);
    expect(await cabinetReport(s.otherCtx, s.appointmentId)).toBeNull();
    const seen = await cabinetReport(s.ctx, s.appointmentId);
    expect(seen).toMatchObject({ reason: "cut_short", patientNote: "S-a închis după 2 minute.", facts: { outcome: "completed" } });
    expect(await answerReport(s.otherCtx, s.appointmentId, "Nu")).toMatchObject({ ok: false });
    expect(await answerReport(s.ctx, s.appointmentId, "Apelul a durat 15 minute.")).toEqual({ ok: true });
    expect(await reportsAwaitingCabinet(s.ctx)).toEqual([]);

    // The Platform decides once; the patient sees it.
    expect(await decideReport(s.appointmentId, { decision: "not_held", note: "Jurnalul arată o întrerupere." }, "user_platform")).toEqual({ ok: true });
    expect(await decideReport(s.appointmentId, { decision: "held" }, "user_platform")).toMatchObject({ ok: false });
    expect(await answerReport(s.ctx, s.appointmentId, "Altă versiune")).toMatchObject({ ok: false });
    expect((await myReportState(s.patient, s.appointmentId))?.report).toMatchObject({ reason: "cut_short", decision: "not_held" });
  });

  it("offers no «Nu s-a ținut» for one already marked not held", async () => {
    const s = await inCall();
    await closeTeleconsult(s.ctx, s.appointmentId, { outcome: "technical" }, new Date(), { email: async () => true });
    expect(await myReportState(s.patient, s.appointmentId)).toEqual({ canReport: false, report: null });
  });

  it("reads the call quality per cabinet without error", async () => {
    expect(Array.isArray(await callQuality(30))).toBe(true);
  });

  // ── The chat (#254) ─────────────────────────────────────────────────────
  it("lets the patient and the appointment's doctor write, from the booking; nobody else reads", async () => {
    const s = await setup();
    const patient = { kind: "patient" as const, ctx: s.patient };
    const doctor = { kind: "doctor" as const, ctx: s.ctx };
    expect(await chatHead(patient, s.appointmentId)).toEqual({ count: 0, open: true });
    expect(await sendChat(patient, s.appointmentId, { body: "  " })).toMatchObject({ ok: false });
    expect(await sendChat(patient, s.appointmentId, { body: "Am analizele de luna trecută." })).toEqual({ ok: true });
    expect(await sendChat(doctor, s.appointmentId, { body: "Le puteți trimite aici." })).toEqual({ ok: true });
    expect(await chatHead(doctor, s.appointmentId)).toEqual({ count: 2, open: true });
    const seen = await readChat(doctor, s.appointmentId);
    expect(seen?.messages.map((m) => [m.author, m.body])).toEqual([
      ["patient", "Am analizele de luna trecută."],
      ["doctor", "Le puteți trimite aici."],
    ]);
    // Another doctor of the cabinet, another account: nothing.
    expect(await readChat({ kind: "doctor", ctx: s.otherCtx }, s.appointmentId)).toBeNull();
    expect(await sendChat({ kind: "doctor", ctx: s.otherCtx }, s.appointmentId, { body: "x" })).toMatchObject({ ok: false });
    expect(await readChat({ kind: "patient", ctx: account(mail()) }, s.appointmentId)).toBeNull();
    // The Recepție's RLS sees no message (0149).
    const reception: PracticeContext = { ...s.ctx, memberId: randomUUID(), clinicalRole: "receptionist" };
    const visible = await runWithAuditedPracticeContext(reception, { action: "teleconsult_chat.read" }, async (tx) =>
      (await tx.execute(sql`select count(*)::int as n from tier2.teleconsult_messages where appointment_id = ${s.appointmentId}`)) as unknown as { n: number }[],
    );
    expect(visible[0].n).toBe(0);
  });

  it("keeps only what the bytes prove is an image or a PDF, and closes with the call", async () => {
    const s = await inCall();
    const patient = { kind: "patient" as const, ctx: s.patient };
    const prep = await prepareChatUploads(patient, s.appointmentId, [
      { mime: "image/png", size: 100 },
      { mime: "image/png", size: 100 },
    ]);
    if (!prep.ok) throw new Error(prep.message);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 2]);
    await storageAdmin.storage.from(CHAT_BUCKET).upload(prep.uploads[0].path, new Blob([png]), { contentType: "image/png" });
    await storageAdmin.storage.from(CHAT_BUCKET).upload(prep.uploads[1].path, new Blob([gif]), { contentType: "image/png" });
    expect(await sendChat(patient, s.appointmentId, { body: "", files: [{ path: prep.uploads[1].path, name: "x.png" }] })).toMatchObject({
      ok: false,
      message: "Atașați doar imagini (JPEG, PNG) sau PDF.",
    });
    expect(await sendChat(patient, s.appointmentId, { body: "", files: [{ path: "pending/p_altcineva/" + randomUUID(), name: "x.png" }] })).toMatchObject({ ok: false });
    expect(await sendChat(patient, s.appointmentId, { body: "", files: [{ path: prep.uploads[0].path, name: "C:\\poze\\eczema.png" }] })).toEqual({ ok: true });
    const [m] = (await readChat({ kind: "doctor", ctx: s.ctx }, s.appointmentId))!.messages;
    expect(m.files).toEqual([expect.objectContaining({ name: "eczema.png", mime: "image/png", url: expect.stringContaining("http") })]);

    await closeTeleconsult(s.ctx, s.appointmentId, { outcome: "completed" });
    expect(await chatHead(patient, s.appointmentId)).toEqual({ count: 1, open: false });
    expect(await sendChat(patient, s.appointmentId, { body: "Încă ceva" })).toMatchObject({ ok: false });
    expect((await readChat(patient, s.appointmentId))?.messages).toHaveLength(1);
  });

  // ── The scribe in the call (#255) ───────────────────────────────────────
  /** The scribe needs the Professional plan and a note template on the visit type (scribe-capture.test.ts). */
  async function scribeReady(practiceId: string, appointmentId: string) {
    await db1.update(practices).set({ subscriptionTier: "professional" }).where(eq(practices.id, practiceId));
    const [t] = await db1
      .insert(formTemplates)
      .values({ practiceId, kind: "clinical_note", name: "Notă teleconsultație", status: "active", currentVersion: 1 })
      .returning({ id: formTemplates.id });
    await db1.insert(formTemplateVersions).values({ templateId: t.id, version: 1, schema: { title: "v1", locale: "ro", fields: [] }, publishedAt: new Date() });
    const [a] = await db1.select({ vt: appointments.visitTypeId }).from(appointments).where(eq(appointments.id, appointmentId));
    await db1.update(visitTypes).set({ noteTemplateId: t.id }).where(eq(visitTypes.id, a.vt));
  }

  it("starts the scribe only in the call and only with the patient's consent, which may change until the call", async () => {
    const s = await setup();
    await scribeReady(s.practiceId, s.appointmentId);
    await recordAcceptance(s.patient, { appointmentId: s.appointmentId, patientId: s.patientId, infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: false });
    await patientCallAccess(s.patient, s.appointmentId);
    expect(await doctorCallAccess(s.ctx, s.appointmentId)).toMatchObject({ ok: true, scribeConsent: false, patientId: s.patientId });
    expect(await startTeleconsultScribe(s.ctx, s.appointmentId)).toMatchObject({ ok: false }); // not admitted yet
    // The patient allows it before entering.
    expect(await setScribeConsent(s.patient, { appointmentId: s.appointmentId, patientId: s.patientId, scribeConsent: true })).toEqual({ ok: true });
    expect(await doctorCallAccess(s.ctx, s.appointmentId)).toMatchObject({ ok: true, scribeConsent: true });
    await markAdmitted(s.ctx, s.appointmentId);
    // In the call, the decision stands.
    expect(await setScribeConsent(s.patient, { appointmentId: s.appointmentId, patientId: s.patientId, scribeConsent: false })).toMatchObject({ ok: false });
    expect(await startTeleconsultScribe(s.otherCtx, s.appointmentId)).toMatchObject({ ok: false });
    const started = await startTeleconsultScribe(s.ctx, s.appointmentId);
    if (!started.ok) throw new Error(JSON.stringify(started.error));
    const [visit] = await runWithAuditedPracticeContext(s.ctx, { action: "visit.read" }, async (tx) =>
      (await tx.execute(sql`select setting, appointment_id, status from tier2.visits where id = ${started.visitId}`)) as unknown as {
        setting: string;
        appointment_id: string;
        status: string;
      }[],
    );
    expect(visit).toEqual({ setting: "telemedicine", appointment_id: s.appointmentId, status: "in_progress" });
  });

  it("refuses the scribe when the patient did not consent", async () => {
    const s = await inCall();
    await scribeReady(s.practiceId, s.appointmentId);
    await markAdmitted(s.ctx, s.appointmentId);
    expect(await startTeleconsultScribe(s.ctx, s.appointmentId)).toMatchObject({ ok: false, error: { code: "CONSENT_MISSING" } });
  });
});
