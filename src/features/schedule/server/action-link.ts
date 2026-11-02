import "server-only";

import { and, eq, inArray } from "drizzle-orm";

import { selfServiceHours } from "@/features/reception/selfService";
import { hashAppointmentKey } from "@/features/schedule/server/action-key";
import {
  type BookingDeps,
  cancelAppointmentForContext,
  confirmAppointmentForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";
import { listSlots, type Slot } from "@/features/schedule/server/slots";
import { systemPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointmentActionKeys, appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// The Programare's page (tickets #71 and #72, spec #65): the link in a
// Programare's e-mail opens /programare/<key>, where the Pacient confirms,
// moves or cancels it.
//
// The key is the only credential (action-key.ts mints it, 0115 stores its
// hash). Every e-mail mints its own, so a newer one never kills an older link.
//
// Opening the page changes nothing: mail scanners open links on their own
// (the rule of the unsubscribe page). Only the buttons act, and each one
// re-derives what it may do from the Programare at that moment:
//   - «Confirm prezența»: a booked Programare that has not started becomes
//     confirmed, so it is never marked a neprezentare;
//   - «Anulez»: until the Cabinet's deadline, its self-service window
//     (Organizație › Recepție, 24 h by default). Later, the page sends the
//     Pacient to the Cabinet's phone.
//   - «Mut» (/programare/<key>/mut): the same deadline. It offers the free
//     hours of the same Medic, for the same visit type, from the slot engine
//     (listSlots), and moves only to one of them.
// The writes go through the Programare's own funnel functions, so whatever
// they do (revoking the forms, the e-mails) happens here too.
//
// The patient portal (ticket #86) offers the same three buttons on the
// account's own Programări: the rules below take the Programare found, by
// its key here, by the account's Pacienți there (portal/server/appointments).

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the page shows: the Programare, and which buttons it offers. */
export type AppointmentPage =
  | { found: false }
  | {
      found: true;
      practiceName: string;
      practicePhone: string | null;
      address: string | null;
      startsAt: Date;
      physicianName: string;
      visitTypeName: string;
      /** «past»: it has started, or it was held or missed. */
      state: "booked" | "confirmed" | "cancelled" | "past";
      canConfirm: boolean;
      canCancel: boolean;
      /** «Mut»: the same deadline as cancelling. */
      canMove: boolean;
      /** The Cabinet's deadline: cancelling and moving end this many hours before. */
      cancelHours: number;
    };

/** The Programare a key opens. Reads only. */
export async function openAppointmentByKey(key: string, now: Date = new Date()): Promise<AppointmentPage> {
  const found = await findByKey(key);
  return found ? appointmentView(found.appt, now) : { found: false };
}

/** What a Programare offers now: its details and which buttons apply. */
export function appointmentView(appt: SelfServiceAppointment, now: Date = new Date()): AppointmentPage & { found: true } {
  const cancelHours = selfServiceHours(appt.settings);
  const started = appt.startsAt.getTime() <= now.getTime();
  const state =
    appt.status === "cancelled"
      ? "cancelled"
      : started || appt.status === "completed" || appt.status === "no_show"
        ? "past"
        : (appt.status as "booked" | "confirmed");
  const live = state === "booked" || state === "confirmed";
  const changeable = live && beforeDeadline(appt.startsAt, cancelHours, now);
  return {
    found: true,
    practiceName: appt.practiceName,
    practicePhone: appt.contactPhone,
    address: [appt.addressLine, appt.city, appt.county].filter(Boolean).join(", ") || null,
    startsAt: appt.startsAt,
    physicianName: appt.physicianName,
    visitTypeName: appt.visitTypeName,
    state,
    canConfirm: state === "booked",
    canCancel: changeable,
    canMove: changeable,
    cancelHours,
  };
}

export type KeyActionResult =
  | { ok: true }
  /** «unavailable»: «Mut» to an hour that is not (or no longer) free. */
  | { ok: false; reason: "invalid" | "closed" | "too_late" | "unavailable" };

/**
 * «Confirm prezența»: a booked Programare that has not started becomes
 * confirmed. Pressing it again on a confirmed one is fine; a cancelled or
 * past Programare is «closed».
 */
export async function confirmAppointmentByKey(key: string, now: Date = new Date()): Promise<KeyActionResult> {
  const found = await findByKey(key);
  return found ? confirmAppointment(found.appt, now) : { ok: false, reason: "invalid" };
}

export async function confirmAppointment(appt: SelfServiceAppointment, now: Date = new Date()): Promise<KeyActionResult> {
  if (appt.status === "confirmed" && appt.startsAt.getTime() > now.getTime()) return { ok: true };
  if (appt.status !== "booked" || appt.startsAt.getTime() <= now.getTime()) return { ok: false, reason: "closed" };
  const result = await confirmAppointmentForContext(systemPracticeContext(appt.practiceId), {
    appointmentId: appt.id,
  });
  return result.ok ? { ok: true } : { ok: false, reason: "closed" };
}

/**
 * «Anulez»: until the Cabinet's deadline (its self-service window). Past it,
 * «too_late», and the page sends the Pacient to the Cabinet's phone. The
 * cancellation goes through the Programare's cancel funnel, like a cancel
 * from the calendar: the forms' link stops and the Pacient gets the
 * cancellation e-mail (ticket #70).
 */
export async function cancelAppointmentByKey(key: string, now: Date = new Date()): Promise<KeyActionResult> {
  const found = await findByKey(key);
  return found ? cancelAppointment(found.appt, now) : { ok: false, reason: "invalid" };
}

export async function cancelAppointment(appt: SelfServiceAppointment, now: Date = new Date()): Promise<KeyActionResult> {
  const refused = changeRefusal(appt, now);
  if (refused) return { ok: false, reason: refused };
  const result = await cancelAppointmentForContext(systemPracticeContext(appt.practiceId), {
    appointmentId: appt.id,
  });
  return result.ok ? { ok: true } : { ok: false, reason: "closed" };
}

/** How far ahead «Mut» looks for free hours. */
export const MOVE_WINDOW_DAYS = 28;

export type FreeSlot = { startsAt: Date; physicianName: string };

export type FreeSlotsResult = { ok: true; slots: FreeSlot[] } | { ok: false; reason: "invalid" | "closed" | "too_late" };

/**
 * «Mut»: the free hours the Programare can move to — the same Medic, the
 * same visit type, from the slot engine (listSlots), for the next
 * MOVE_WINDOW_DAYS. Reads only.
 */
export async function freeSlotsByKey(key: string, now: Date = new Date()): Promise<FreeSlotsResult> {
  const found = await findByKey(key);
  return found ? freeSlots(found.appt, now) : { ok: false, reason: "invalid" };
}

export async function freeSlots(appt: SelfServiceAppointment, now: Date = new Date()): Promise<FreeSlotsResult> {
  const refused = changeRefusal(appt, now);
  if (refused) return { ok: false, reason: refused };
  const slots = await moveSlots(appt, now);
  return { ok: true, slots: slots.map((s) => ({ startsAt: new Date(s.startsAt), physicianName: s.physicianName })) };
}

/**
 * «Mut», confirmed: the Programare moves to the hour picked, through the move
 * funnel (rescheduleAppointmentForContext), so the Pacient gets the move
 * e-mail (ticket #70) and the reminder is reset, like a move from the calendar.
 */
export async function moveAppointmentByKey(
  key: string,
  startsAt: string | Date,
  now: Date = new Date(),
  deps: BookingDeps = {},
): Promise<KeyActionResult> {
  const found = await findByKey(key);
  return found ? moveAppointment(found.appt, startsAt, now, deps) : { ok: false, reason: "invalid" };
}

export async function moveAppointment(
  appt: SelfServiceAppointment,
  startsAt: string | Date,
  now: Date = new Date(),
  deps: BookingDeps = {},
): Promise<KeyActionResult> {
  const refused = changeRefusal(appt, now);
  if (refused) return { ok: false, reason: refused };
  // Only an hour the page offers: the funnel itself moves to any time.
  const wanted = new Date(startsAt).getTime();
  const free = Number.isNaN(wanted) ? [] : await moveSlots(appt, now);
  if (!free.some((s) => new Date(s.startsAt).getTime() === wanted)) return { ok: false, reason: "unavailable" };
  const result = await rescheduleAppointmentForContext(
    systemPracticeContext(appt.practiceId),
    { appointmentId: appt.id, startsAt: new Date(wanted) },
    deps,
  );
  if (result.ok) return { ok: true };
  // Taken in the meantime (the database refuses a double booking).
  return { ok: false, reason: result.error.code === "CONFLICT" ? "unavailable" : "closed" };
}

/** «Anulez» and «Mut»: a live Programare, until the Cabinet's deadline. */
function changeRefusal(
  appt: { status: string; startsAt: Date; settings: unknown },
  now: Date,
): "closed" | "too_late" | null {
  if (appt.status !== "booked" && appt.status !== "confirmed") return "closed";
  if (!beforeDeadline(appt.startsAt, selfServiceHours(appt.settings), now)) return "too_late";
  return null;
}

async function moveSlots(
  appt: { practiceId: string; physicianId: string; visitTypeId: string; startsAt: Date; endsAt: Date },
  now: Date,
): Promise<Slot[]> {
  const slots = await listSlots({
    practiceId: appt.practiceId,
    visitTypeId: appt.visitTypeId,
    physicianId: appt.physicianId,
    from: now,
    to: new Date(now.getTime() + MOVE_WINDOW_DAYS * 86_400_000),
  });
  const durationMs = appt.endsAt.getTime() - appt.startsAt.getTime();
  const endByStart = new Map(slots.map((s) => [new Date(s.startsAt).getTime(), new Date(s.endsAt).getTime()]));
  return slots.filter((s) => {
    const start = new Date(s.startsAt).getTime();
    let covered: number | undefined = start;
    while (covered !== undefined && covered < start + durationMs) covered = endByStart.get(covered);
    return covered !== undefined;
  });
}

function beforeDeadline(startsAt: Date, cancelHours: number, now: Date): boolean {
  return now.getTime() <= startsAt.getTime() - cancelHours * 3_600_000;
}

const COLUMNS = {
  id: appointments.id,
  patientRef: appointments.patientRef,
  practiceId: appointments.practiceId,
  status: appointments.status,
  startsAt: appointments.startsAt,
  endsAt: appointments.endsAt,
  physicianId: appointments.physicianId,
  visitTypeId: appointments.visitTypeId,
  physicianName: members.displayName,
  visitTypeName: visitTypes.name,
  // A Teleconsultație (#252): the portal page shows its information and acceptance.
  modality: appointments.modality,
  priceCents: visitTypes.priceCents,
  physicianSpecialty: members.specialty,
  practiceName: practices.name,
  settings: practices.settings,
  addressLine: practices.addressLine,
  city: practices.city,
  county: practices.county,
  contactPhone: practices.contactPhone,
};

/** A Programare with what its page needs: the Cabinet, the Medic, the visit type. */
export type SelfServiceAppointment = {
  id: string;
  patientRef: string;
  practiceId: string;
  status: string;
  startsAt: Date;
  endsAt: Date;
  physicianId: string;
  visitTypeId: string;
  physicianName: string;
  visitTypeName: string;
  modality: string;
  priceCents: number;
  physicianSpecialty: string | null;
  practiceName: string;
  settings: unknown;
  addressLine: string | null;
  city: string | null;
  county: string | null;
  contactPhone: string | null;
};

/**
 * The Programări by id. NO access check: the caller has already decided
 * these are the account's own (the portal reads them by its Pacienți).
 */
export async function findAppointmentsById(ids: string[]): Promise<SelfServiceAppointment[]> {
  const wanted = ids.filter((id) => UUID_RE.test(id));
  if (wanted.length === 0) return [];
  return (await db1
    .select(COLUMNS)
    .from(appointments)
    .innerJoin(practices, eq(practices.id, appointments.practiceId))
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(inArray(appointments.id, wanted))) as SelfServiceAppointment[];
}

/** Every Programare of these Pacienți, oldest first. Same caveat: no access check. */
export async function findAppointmentsByPatients(patientIds: string[]): Promise<SelfServiceAppointment[]> {
  if (patientIds.length === 0) return [];
  return (await db1
    .select(COLUMNS)
    .from(appointments)
    .innerJoin(practices, eq(practices.id, appointments.practiceId))
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(inArray(appointments.patientRef, patientIds))
    .orderBy(appointments.startsAt)) as SelfServiceAppointment[];
}

async function findByKey(key: string): Promise<{ appt: SelfServiceAppointment } | null> {
  if (!key || key.length > 200) return null;
  const practiceId = key.slice(0, key.indexOf("."));
  if (!UUID_RE.test(practiceId)) return null;
  const [appt] = await db1
    .select(COLUMNS)
    .from(appointmentActionKeys)
    .innerJoin(appointments, eq(appointments.id, appointmentActionKeys.appointmentId))
    .innerJoin(practices, eq(practices.id, appointments.practiceId))
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointmentActionKeys.keyHash, hashAppointmentKey(key)),
        // The practice in the key must be the Programare's own.
        eq(appointmentActionKeys.practiceId, practiceId),
        eq(appointments.practiceId, practiceId),
      ),
    )
    .limit(1);
  return appt ? { appt: appt as SelfServiceAppointment } : null;
}
