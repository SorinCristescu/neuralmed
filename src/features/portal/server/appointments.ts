import "server-only";

import { portalAppointmentEvent } from "@/features/notifications/center";
import { recordPatientEvent } from "@/features/notifications/server/center";
import {
  appointmentView,
  cancelAppointment,
  confirmAppointment,
  findAppointmentsById,
  findAppointmentsByPatients,
  freeSlots,
  moveAppointment,
  type AppointmentPage,
  type FreeSlotsResult,
  type KeyActionResult,
  type SelfServiceAppointment,
} from "@/features/schedule/server/action-link";
import { logAccess } from "@/lib/db/audit/log";
import { runWithAuditedPortalAccount, type PatientPortalContext } from "@/lib/db/session";

// The account's Programări (#142, #86): every Pacient the account sees (#82),
// at every cabinet, and the three buttons on each, «Confirm prezența», «Mut»
// and «Anulez», until the Cabinet's deadline.
//
// The Pacienți come from the verified account (runWithAuditedPortalAccount,
// one audit row each); the appointments are tier1 rows keyed by those ids,
// so nothing a request carries can widen the list or reach a Programare of
// someone else: an id the account does not own answers exactly like one that
// does not exist.
//
// The writes are the Programare page's own (schedule/server/action-link):
// the same deadline, the same free hours, the same funnel functions with
// their forms and e-mails. Each one is recorded on the audit log as done by
// this account, through the portal (Canal «portal»).

export type PortalAppointmentStatus = "booked" | "confirmed" | "completed" | "no_show" | "cancelled";

export type PortalAppointment = {
  id: string;
  patientId: string;
  practiceName: string;
  physicianName: string;
  visitTypeName: string;
  startsAt: string; // ISO instant
  endsAt: string;
  status: PortalAppointmentStatus;
  /** «video»: a Teleconsultație (#252). */
  modality: "office" | "video";
  /** «Confirm prezența» applies. */
  canConfirm: boolean;
  /** «Mut» and «Anulez» apply: a live Programare before the Cabinet's deadline. */
  canChange: boolean;
};

/** One Programare of the account, with its page. */
export type PortalAppointmentDetail = PortalAppointment & {
  page: Extract<AppointmentPage, { found: true }>;
};

async function accountPatientIds(ctx: PatientPortalContext): Promise<string[]> {
  const ids = await runWithAuditedPortalAccount(
    ctx,
    { action: "portal.read", resourceTable: "tier1.appointments" },
    async (_tx, people) => people.map((p) => p.id),
  );
  return ids ?? [];
}

function toPortal(appt: SelfServiceAppointment, now: Date): PortalAppointment {
  const view = appointmentView(appt, now);
  return {
    id: appt.id,
    patientId: appt.patientRef,
    practiceName: appt.practiceName,
    physicianName: appt.physicianName ?? "Medic",
    visitTypeName: appt.visitTypeName,
    startsAt: new Date(appt.startsAt).toISOString(),
    endsAt: new Date(appt.endsAt).toISOString(),
    status: appt.status as PortalAppointmentStatus,
    modality: appt.modality === "video" ? "video" : "office",
    canConfirm: view.canConfirm,
    canChange: view.canCancel,
  };
}

export async function listPortalAppointments(ctx: PatientPortalContext, now: Date = new Date()): Promise<PortalAppointment[]> {
  const ids = await accountPatientIds(ctx);
  return (await findAppointmentsByPatients(ids)).map((a) => toPortal(a, now));
}

/** The Programare, when it is one of the account's own; null otherwise. */
async function ownAppointment(ctx: PatientPortalContext, appointmentId: string): Promise<SelfServiceAppointment | null> {
  const ids = await accountPatientIds(ctx);
  if (ids.length === 0) return null;
  const [appt] = await findAppointmentsById([appointmentId]);
  return appt && ids.includes(appt.patientRef) ? appt : null;
}

/** The Programare as the database has it, when it is the account's own (the Teleconsultație block, #252). */
export async function ownPortalAppointment(ctx: PatientPortalContext, appointmentId: string): Promise<SelfServiceAppointment | null> {
  return ownAppointment(ctx, appointmentId);
}

export async function getPortalAppointment(
  ctx: PatientPortalContext,
  appointmentId: string,
  now: Date = new Date(),
): Promise<PortalAppointmentDetail | null> {
  const appt = await ownAppointment(ctx, appointmentId);
  return appt ? { ...toPortal(appt, now), page: appointmentView(appt, now) } : null;
}

export async function portalFreeSlots(ctx: PatientPortalContext, appointmentId: string, now: Date = new Date()): Promise<FreeSlotsResult> {
  const appt = await ownAppointment(ctx, appointmentId);
  return appt ? freeSlots(appt, now) : { ok: false, reason: "invalid" };
}

export type PortalAppointmentAction = { kind: "confirm" } | { kind: "cancel" } | { kind: "move"; startsAt: string };

export async function actOnPortalAppointment(
  ctx: PatientPortalContext,
  appointmentId: string,
  action: PortalAppointmentAction,
  now: Date = new Date(),
): Promise<KeyActionResult> {
  const appt = await ownAppointment(ctx, appointmentId);
  if (!appt) return { ok: false, reason: "invalid" };
  const result =
    action.kind === "confirm"
      ? await confirmAppointment(appt, now)
      : action.kind === "cancel"
        ? await cancelAppointment(appt, now)
        : await moveAppointment(appt, action.startsAt, now);
  if (result.ok) {
    await logAccess({
      actorClerkId: ctx.clerkUserId,
      practiceId: appt.practiceId,
      patientId: appt.patientRef,
      action: `appointment_portal_${action.kind}.write`,
      resourceTable: "tier1.appointments",
      resourceId: appt.id,
    });
    // A move or a cancellation reaches the cabinet's bell (#180).
    const event = portalAppointmentEvent(appt, action);
    if (event) await recordPatientEvent(event);
  }
  return result;
}
