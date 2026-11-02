"use server";

import { z } from "zod";

import {
  doctorCallAccess,
  doctorOwnsSession,
  markAdmitted,
  markPatientSeen,
  patientCallAccess,
  recordIncident,
  sendQuickMessage,
  verifyIdentity,
  type CallActionResult,
  type DoctorCallAccess,
  type PatientCallAccess,
} from "@/features/telemedicine/server/call";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import { setScribeConsent } from "@/features/telemedicine/server/portal";
import { startTeleconsultScribe } from "@/features/telemedicine/server/scribe";
import { closeTeleconsult, journalPreview, moveTeleconsult, type CloseResult } from "@/features/telemedicine/server/close";
import { answerReport, reportNotHeld } from "@/features/telemedicine/server/reports";
import { revalidatePath } from "next/cache";
import { getPracticeContext } from "@/lib/auth/context";

// The call's actions (#253). The patient's take no context: the account comes
// from the verified Clerk session and call.ts checks the Programare is its
// own. The doctor's come from the practice context and act only on their own
// appointment's session.

const id = z.uuid();
const INVALID = { ok: false, message: "Date invalide." } as const;

export async function getMyCall(appointmentId: string): Promise<PatientCallAccess> {
  const ctx = id.safeParse(appointmentId).success ? await portalContextFromClerk() : null;
  return ctx ? patientCallAccess(ctx, appointmentId) : { ok: false, reason: "not_found" };
}

/** The patient's page reports it is still there (waiting room or call); gets the doctor's quick message back. */
export async function imHere(appointmentId: string): Promise<{ message: string | null } | null> {
  const ctx = id.safeParse(appointmentId).success ? await portalContextFromClerk() : null;
  return ctx ? markPatientSeen(ctx, appointmentId) : null;
}

export async function patientIncident(appointmentId: string, kind: string): Promise<void> {
  const ctx = id.safeParse(appointmentId).success ? await portalContextFromClerk() : null;
  if (ctx && (await markPatientSeen(ctx, appointmentId))) await recordIncident(appointmentId, { kind, side: "patient" });
}

export async function getDoctorCall(appointmentId: string): Promise<DoctorCallAccess> {
  if (!id.safeParse(appointmentId).success) return { ok: false, reason: "not_found" };
  return doctorCallAccess(await getPracticeContext(), appointmentId);
}

export async function admitPatient(appointmentId: string): Promise<CallActionResult> {
  if (!id.safeParse(appointmentId).success) return INVALID;
  return markAdmitted(await getPracticeContext(), appointmentId);
}

export async function confirmIdentity(appointmentId: string): Promise<CallActionResult> {
  if (!id.safeParse(appointmentId).success) return INVALID;
  return verifyIdentity(await getPracticeContext(), appointmentId);
}

export async function doctorIncident(appointmentId: string, kind: string): Promise<void> {
  if (!id.safeParse(appointmentId).success) return;
  if (await doctorOwnsSession(await getPracticeContext(), appointmentId)) {
    await recordIncident(appointmentId, { kind, side: "doctor" });
  }
}

const OUTCOME = z.enum(["completed", "converted", "technical", "patient_absent"]);

/** The journal as it would be written now, and whether «Pacientul nu a venit» is open (#256). */
export async function getCloseJournal(appointmentId: string): ReturnType<typeof journalPreview> {
  if (!id.safeParse(appointmentId).success) return INVALID;
  return journalPreview(await getPracticeContext(), appointmentId);
}

/** The doctor closes the Teleconsultație with its outcome (#256). */
export async function closeTeleconsultation(appointmentId: string, outcome: string, reason?: string): Promise<CloseResult> {
  const parsed = OUTCOME.safeParse(outcome);
  if (!id.safeParse(appointmentId).success || !parsed.success) return INVALID;
  return closeTeleconsult(await getPracticeContext(), appointmentId, { outcome: parsed.data, reason: reason?.slice(0, 300) ?? null });
}

/** «Mută teleconsultația»: the journal of this hour, then the calendar (#256). */
export async function moveTeleconsultation(appointmentId: string): ReturnType<typeof moveTeleconsult> {
  if (!id.safeParse(appointmentId).success) return INVALID;
  return moveTeleconsult(await getPracticeContext(), appointmentId);
}

export async function quickMessage(appointmentId: string, key: string): Promise<CallActionResult> {
  if (!id.safeParse(appointmentId).success) return INVALID;
  return sendQuickMessage(await getPracticeContext(), appointmentId, key);
}

/** The patient: «Nu s-a ținut», within 24 h of a held Teleconsultație (#256). */
export async function reportMyTeleconsultNotHeld(appointmentId: string, reason: string, note?: string): Promise<CallActionResult> {
  const ctx = id.safeParse(appointmentId).success ? await portalContextFromClerk() : null;
  if (!ctx) return INVALID;
  const r = await reportNotHeld(ctx, appointmentId, { reason, note: note ?? null });
  if (r.ok) revalidatePath(`/portal/programari/${appointmentId}`);
  return r;
}

/** The cabinet's version of a «Nu s-a ținut» (#256). */
export async function answerTeleconsultReport(appointmentId: string, version: string): Promise<CallActionResult> {
  if (!id.safeParse(appointmentId).success) return INVALID;
  const r = await answerReport(await getPracticeContext(), appointmentId, version);
  if (r.ok) revalidatePath(`/appointments/semnalari/${appointmentId}`);
  return r;
}

/** The doctor starts the scribe in the call (#255); the capture opens on the Fișa. */
export async function startCallScribe(appointmentId: string): Promise<{ ok: true; href: string } | { ok: false; message: string }> {
  if (!id.safeParse(appointmentId).success) return INVALID;
  const r = await startTeleconsultScribe(await getPracticeContext(), appointmentId);
  if (!r.ok) return { ok: false, message: r.error.message };
  return { ok: true, href: `/patients/${r.patientId}?teleconsult=${appointmentId}&visit=${r.visitId}` };
}

/** The patient changes the scribe decision until entering the call (Q-B3). */
export async function setMyScribeConsent(appointmentId: string, patientId: string, allow: boolean): Promise<CallActionResult> {
  const ok = id.safeParse(appointmentId).success && id.safeParse(patientId).success && typeof allow === "boolean";
  const ctx = ok ? await portalContextFromClerk() : null;
  if (!ctx) return INVALID;
  const r = await setScribeConsent(ctx, { appointmentId, patientId, scribeConsent: allow });
  if (r.ok) revalidatePath(`/portal/programari/${appointmentId}`);
  return r;
}
