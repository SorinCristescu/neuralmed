"use server";

import { z } from "zod";

import {
  doctorCallAccess,
  doctorOwnsSession,
  endCall,
  markAdmitted,
  markPatientSeen,
  patientCallAccess,
  recordIncident,
  verifyIdentity,
  type CallActionResult,
  type DoctorCallAccess,
  type PatientCallAccess,
} from "@/features/telemedicine/server/call";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import { getPracticeContext } from "@/lib/auth/context";

// The call's actions (#253). The patient's take no context: the account comes
// from the verified Clerk session and call.ts checks the Programare is its
// own. The doctor's come from the practice context and act only on their own
// appointment's session.

const id = z.uuid();
const INVALID: CallActionResult = { ok: false, message: "Date invalide." };

export async function getMyCall(appointmentId: string): Promise<PatientCallAccess> {
  const ctx = id.safeParse(appointmentId).success ? await portalContextFromClerk() : null;
  return ctx ? patientCallAccess(ctx, appointmentId) : { ok: false, reason: "not_found" };
}

/** The patient's page reports it is still there (waiting room or call). */
export async function imHere(appointmentId: string): Promise<boolean> {
  const ctx = id.safeParse(appointmentId).success ? await portalContextFromClerk() : null;
  return ctx ? markPatientSeen(ctx, appointmentId) : false;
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

export async function closeCall(appointmentId: string): Promise<CallActionResult> {
  if (!id.safeParse(appointmentId).success) return INVALID;
  return endCall(await getPracticeContext(), appointmentId);
}
