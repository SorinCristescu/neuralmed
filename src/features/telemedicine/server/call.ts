import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { ownPortalAppointment } from "@/features/portal/server/appointments";
import { callProvider, callWindow, roomEndsAt } from "@/features/telemedicine/call-window";
import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { isQuickMessage, quickMessageText } from "@/features/telemedicine/live";
import { getAcceptance } from "@/features/telemedicine/server/portal";
import type { PracticeContext } from "@/lib/auth/context";
import { isDemo } from "@/lib/demo/mode";
import { runWithAuditedPracticeContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, teleconsultSessions } from "@/lib/db/tier1/schema";
import { createMeeting, deleteMeeting, wherebyConfigured } from "@/lib/video/whereby";

// The call of a Teleconsultație (docs/plans/telemedicina.md T4, #253).
//
// The room is created the first time the patient or the doctor enters the
// window (callWindow: 10 minutes before until 30 after), and lives as long:
// a cancelled or moved Programare leaves nothing at Whereby. The demo, and a
// developer's machine without WHEREBY_API_KEY, get a «simulated» session:
// same rules, no room (the client's simulator plays both sides). Production
// without the key refuses the call («unavailable»).
//
// The patient gets the room's URL, the appointment's doctor the host URL
// (only they enter, Q-C6), each only while the window is open; the patient
// only after accepting the HG 1133 information (Q-B2, Q-D1).

export type CallProvider = "whereby" | "simulated";

function providerNow(): CallProvider | null {
  return callProvider({ demo: isDemo(), keyed: wherebyConfigured(), production: process.env.NODE_ENV === "production" });
}

type SessionRow = typeof teleconsultSessions.$inferSelect;

/** The session of a Teleconsultație, created with its room on the first entry. */
export async function ensureSession(appt: { id: string; practiceId: string; endsAt: Date }): Promise<SessionRow> {
  const [existing] = await db1.select().from(teleconsultSessions).where(eq(teleconsultSessions.appointmentId, appt.id));
  if (existing) return existing;
  const provider = providerNow();
  if (!provider) throw new Error("No call provider");
  const endsAt = roomEndsAt(appt);
  const meeting = provider === "whereby" ? await createMeeting({ endDate: endsAt, prefix: "tc" }) : null;
  const [inserted] = await db1
    .insert(teleconsultSessions)
    .values({
      appointmentId: appt.id,
      practiceId: appt.practiceId,
      provider,
      meetingId: meeting?.meetingId ?? null,
      roomUrl: meeting?.roomUrl ?? null,
      hostRoomUrl: meeting?.hostRoomUrl ?? null,
      roomEndsAt: endsAt,
    })
    .onConflictDoNothing()
    .returning();
  if (inserted) return inserted;
  // Someone else created it a moment earlier: keep theirs, drop ours.
  if (meeting) await deleteMeeting(meeting.meetingId).catch(() => undefined);
  const [winner] = await db1.select().from(teleconsultSessions).where(eq(teleconsultSessions.appointmentId, appt.id));
  return winner;
}

export type CallRefusal = "unavailable" | "not_found" | "not_video" | "cancelled" | "consent" | "early" | "closed" | "ended";

export type PatientCallAccess =
  | {
      ok: true;
      provider: CallProvider;
      roomUrl: string | null;
      appointmentId: string;
      startsAt: string;
      endsAt: string;
      physicianName: string;
      practiceName: string;
    }
  | { ok: false; reason: CallRefusal; startsAt?: string };

export async function patientCallAccess(
  ctx: PatientPortalContext,
  appointmentId: string,
  now: Date = new Date(),
): Promise<PatientCallAccess> {
  if (!telemedicineEnabled() || !providerNow()) return { ok: false, reason: "unavailable" };
  const appt = await ownPortalAppointment(ctx, appointmentId);
  if (!appt) return { ok: false, reason: "not_found" };
  if (appt.modality !== "video") return { ok: false, reason: "not_video" };
  if (appt.status === "cancelled") return { ok: false, reason: "cancelled" };
  const startsAt = new Date(appt.startsAt).toISOString();
  if (!(await getAcceptance(ctx, { appointmentId, patientId: appt.patientRef }))) {
    return { ok: false, reason: "consent", startsAt };
  }
  const window = callWindow({ startsAt: new Date(appt.startsAt), endsAt: new Date(appt.endsAt) }, now);
  if (window !== "open") return { ok: false, reason: window, startsAt };
  const session = await ensureSession({ id: appt.id, practiceId: appt.practiceId, endsAt: new Date(appt.endsAt) });
  if (session.endedAt) return { ok: false, reason: "ended", startsAt };
  return {
    ok: true,
    provider: session.provider as CallProvider,
    roomUrl: session.roomUrl,
    appointmentId: appt.id,
    startsAt,
    endsAt: new Date(appt.endsAt).toISOString(),
    physicianName: appt.physicianName,
    practiceName: appt.practiceName,
  };
}

/** The patient's name and whether they allowed the scribe (Q-B3), read on the cabinet's side for the call panel. */
async function patientForCall(ctx: PracticeContext, appointmentId: string, patientId: string): Promise<{ name: string; scribeConsent: boolean }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "teleconsult_acceptance.read", resourceTable: "tier2.teleconsult_acceptances", patientId },
    async (tx) =>
      (await tx.execute(sql`
        select p.full_name,
               coalesce((select a.scribe_consent from tier2.teleconsult_acceptances a
                          where a.appointment_id = ${appointmentId} and a.patient_id = p.id), false) as scribe_consent
          from tier2.patients p where p.id = ${patientId}
      `)) as unknown as { full_name: string; scribe_consent: boolean }[],
  );
  return { name: rows[0]?.full_name ?? "Pacient", scribeConsent: rows[0]?.scribe_consent === true };
}

export type DoctorCallAccess =
  | {
      ok: true;
      provider: CallProvider;
      hostRoomUrl: string | null;
      appointmentId: string;
      startsAt: string;
      endsAt: string;
      physicianName: string;
      identityVerifiedAt: string | null;
      admittedAt: string | null;
      patientId: string;
      patientName: string;
      /** The patient allowed the scribe in the portal (Q-B3). */
      scribeConsent: boolean;
    }
  | { ok: false; reason: CallRefusal | "not_your_patient" };

export async function doctorCallAccess(
  ctx: PracticeContext,
  appointmentId: string,
  now: Date = new Date(),
): Promise<DoctorCallAccess> {
  if (!telemedicineEnabled() || !providerNow()) return { ok: false, reason: "unavailable" };
  const [appt] = await db1
    .select({
      id: appointments.id,
      practiceId: appointments.practiceId,
      physicianId: appointments.physicianId,
      patientRef: appointments.patientRef,
      modality: appointments.modality,
      status: appointments.status,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      physicianName: members.displayName,
    })
    .from(appointments)
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .where(and(eq(appointments.id, appointmentId), eq(appointments.practiceId, ctx.practiceId)));
  if (!appt) return { ok: false, reason: "not_found" };
  if (appt.modality !== "video") return { ok: false, reason: "not_video" };
  // Only the appointment's own doctor enters (Q-C6).
  if (appt.physicianId !== ctx.memberId) return { ok: false, reason: "not_your_patient" };
  if (appt.status === "cancelled") return { ok: false, reason: "cancelled" };
  const window = callWindow(appt, now);
  if (window !== "open") return { ok: false, reason: window };
  const session = await ensureSession(appt);
  if (session.endedAt) return { ok: false, reason: "ended" };
  const patient = await patientForCall(ctx, appt.id, appt.patientRef).catch(() => ({ name: "Pacient", scribeConsent: false }));
  await db1
    .update(teleconsultSessions)
    .set({ doctorJoinedAt: sql`coalesce(${teleconsultSessions.doctorJoinedAt}, now())` })
    .where(eq(teleconsultSessions.appointmentId, appt.id));
  return {
    ok: true,
    provider: session.provider as CallProvider,
    hostRoomUrl: session.hostRoomUrl,
    appointmentId: appt.id,
    startsAt: appt.startsAt.toISOString(),
    endsAt: appt.endsAt.toISOString(),
    physicianName: appt.physicianName,
    identityVerifiedAt: session.identityVerifiedAt?.toISOString() ?? null,
    admittedAt: session.admittedAt?.toISOString() ?? null,
    patientId: appt.patientRef,
    patientName: patient.name,
    scribeConsent: patient.scribeConsent,
  };
}

/**
 * The patient's page is in the waiting room or the call (Azi's «Vă așteaptă»).
 * Answers with the doctor's quick message, if one is fresh; null when the
 * Programare isn't theirs or the call is over.
 */
export async function markPatientSeen(
  ctx: PatientPortalContext,
  appointmentId: string,
): Promise<{ message: string | null } | null> {
  const appt = await ownPortalAppointment(ctx, appointmentId);
  if (!appt || appt.modality !== "video") return null;
  const [row] = await db1
    .update(teleconsultSessions)
    .set({
      patientArrivedAt: sql`coalesce(${teleconsultSessions.patientArrivedAt}, now())`,
      patientLastSeenAt: sql`now()`,
    })
    .where(and(eq(teleconsultSessions.appointmentId, appointmentId), isNull(teleconsultSessions.endedAt)))
    .returning({ key: teleconsultSessions.doctorMessage, at: teleconsultSessions.doctorMessageAt });
  return row ? { message: quickMessageText(row) } : null;
}

/** The appointment's doctor, while the session is open: the only one who may act on the call. */
export async function ownSession(ctx: PracticeContext, appointmentId: string): Promise<SessionRow | null> {
  const [row] = await db1
    .select({ session: teleconsultSessions, physicianId: appointments.physicianId })
    .from(teleconsultSessions)
    .innerJoin(appointments, eq(appointments.id, teleconsultSessions.appointmentId))
    .where(and(eq(teleconsultSessions.appointmentId, appointmentId), eq(teleconsultSessions.practiceId, ctx.practiceId)));
  return row && row.physicianId === ctx.memberId ? row.session : null;
}

/** Whether this is the appointment's doctor, on a session that exists. */
export async function doctorOwnsSession(ctx: PracticeContext, appointmentId: string): Promise<boolean> {
  return (await ownSession(ctx, appointmentId)) !== null;
}

export type CallActionResult = { ok: true } | { ok: false; message: string };
const NOT_YOURS: CallActionResult = { ok: false, message: "Teleconsultația nu a fost găsită." };

/** The doctor let the patient in from the waiting room. */
export async function markAdmitted(ctx: PracticeContext, appointmentId: string): Promise<CallActionResult> {
  const s = await ownSession(ctx, appointmentId);
  if (!s) return NOT_YOURS;
  await db1
    .update(teleconsultSessions)
    .set({ admittedAt: sql`coalesce(${teleconsultSessions.admittedAt}, now())` })
    .where(eq(teleconsultSessions.appointmentId, appointmentId));
  return { ok: true };
}

/** «Am verificat actul de identitate» (Q-C3). */
export async function verifyIdentity(ctx: PracticeContext, appointmentId: string): Promise<CallActionResult> {
  const s = await ownSession(ctx, appointmentId);
  if (!s) return NOT_YOURS;
  await db1
    .update(teleconsultSessions)
    .set({ identityVerifiedAt: new Date(), identityVerifiedBy: ctx.memberId })
    .where(eq(teleconsultSessions.appointmentId, appointmentId));
  return { ok: true };
}

/** A quick message to the waiting patient (Q-C5): one of a fixed list, never free text. */
export async function sendQuickMessage(ctx: PracticeContext, appointmentId: string, key: string): Promise<CallActionResult> {
  if (!isQuickMessage(key)) return { ok: false, message: "Mesaj necunoscut." };
  const s = await ownSession(ctx, appointmentId);
  if (!s || s.endedAt) return NOT_YOURS;
  await db1
    .update(teleconsultSessions)
    .set({ doctorMessage: key, doctorMessageAt: new Date() })
    .where(eq(teleconsultSessions.appointmentId, appointmentId));
  return { ok: true };
}

const INCIDENTS = new Set(["reconnecting", "reconnected", "connection_lost"]);

/** A technical incident in the call, for the journal in the Fișa (HG 1133 art. 10). */
export async function recordIncident(
  appointmentId: string,
  input: { kind: string; side: "doctor" | "patient" },
): Promise<void> {
  if (!INCIDENTS.has(input.kind)) return;
  const entry = JSON.stringify([{ at: new Date().toISOString(), kind: input.kind, side: input.side }]);
  await db1
    .update(teleconsultSessions)
    .set({ incidents: sql`${teleconsultSessions.incidents} || ${entry}::jsonb` })
    .where(and(eq(teleconsultSessions.appointmentId, appointmentId), isNull(teleconsultSessions.endedAt)));
}
