import "server-only";

import { recordPatientEvent } from "@/features/notifications/server/center";
import { and, eq, inArray } from "drizzle-orm";

import { bookAppointmentForContext, type BookingDeps } from "@/features/schedule/server/appointments";
import { listSlots } from "@/features/schedule/server/slots";
import { systemPracticeContext } from "@/lib/auth/context";
import { logAccess } from "@/lib/db/audit/log";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, visitTypes } from "@/lib/db/tier1/schema";

import { listPortalFamily, type PortalPerson } from "./practices";

// A new Programare from the portal (ticket #87). The account books for one of
// its Pacienți (the holder or a Persoană în grijă), at a Cabinet where that
// Pacient already is one, a visit type the Cabinet allows online (0122), with
// a Medic who does it, at a free hour from the slot engine (listSlots).
//
// Everything the request names (the person, the Cabinet, the visit type, the
// Medic, the hour) is checked again here against what the account may book:
// a value outside it answers «invalid» and writes nothing. The booking goes
// through the scheduling funnel with Canal «portal», so the Programare is
// like any other: the confirmation e-mail, the forms, the reminder. It is on
// the audit log as this account's.

/** How far ahead the portal offers hours. */
export const BOOKING_WINDOW_DAYS = 28;

export type BookingPhysician = { id: string; name: string };
export type BookingVisitType = { id: string; name: string; durationMin: number; physicians: BookingPhysician[] };
export type BookingPractice = { id: string; name: string; visitTypes: BookingVisitType[] };
export type BookingPerson = { id: string; fullName: string; relation: PortalPerson["relation"]; practices: BookingPractice[] };

/** Who the account may book for, where, and what: only what has something to offer. */
export async function portalBookingOptions(ctx: PatientPortalContext): Promise<BookingPerson[]> {
  const family = await listPortalFamily(ctx);
  const practiceIds = [...new Set(family.flatMap((p) => p.practices.map((c) => c.id)))];
  if (practiceIds.length === 0) return [];

  const types = await db1
    .select({
      id: visitTypes.id,
      practiceId: visitTypes.practiceId,
      name: visitTypes.name,
      durationMin: visitTypes.durationMin,
      specialty: visitTypes.specialty,
    })
    .from(visitTypes)
    .where(and(inArray(visitTypes.practiceId, practiceIds), eq(visitTypes.active, true), eq(visitTypes.onlineBooking, true)))
    .orderBy(visitTypes.name);
  if (types.length === 0) return [];

  // The slot engine's rule: a Medic of the Cabinet, of the visit type's specialty.
  const doctors = await db1
    .select({ id: members.id, practiceId: members.practiceId, name: members.displayName, specialty: members.specialty })
    .from(members)
    .where(and(inArray(members.practiceId, practiceIds), eq(members.role, "physician"), eq(members.status, "active")))
    .orderBy(members.displayName);

  const offer = (practiceId: string): BookingVisitType[] =>
    types
      .filter((t) => t.practiceId === practiceId)
      .map((t) => ({
        id: t.id,
        name: t.name,
        durationMin: t.durationMin,
        physicians: doctors
          .filter((d) => d.practiceId === practiceId && d.specialty === t.specialty)
          .map((d) => ({ id: d.id, name: d.name ?? "Medic" })),
      }))
      .filter((t) => t.physicians.length > 0);

  return family
    .map((p) => ({
      id: p.id,
      fullName: p.fullName,
      relation: p.relation,
      practices: p.practices.map((c) => ({ id: c.id, name: c.name, visitTypes: offer(c.id) })).filter((c) => c.visitTypes.length > 0),
    }))
    .filter((p) => p.practices.length > 0);
}

export type BookingChoice = { patientId: string; practiceId: string; visitTypeId: string; physicianId: string };

/** The choice, when the account may make it; null otherwise. */
async function allowed(ctx: PatientPortalContext, choice: BookingChoice) {
  const options = await portalBookingOptions(ctx);
  const visitType = options
    .find((p) => p.id === choice.patientId)
    ?.practices.find((c) => c.id === choice.practiceId)
    ?.visitTypes.find((t) => t.id === choice.visitTypeId);
  return visitType?.physicians.some((d) => d.id === choice.physicianId) ? visitType : null;
}

export type BookingSlotsResult = { ok: true; slots: { startsAt: Date }[] } | { ok: false; reason: "invalid" };

/** The free hours for this choice, for the next BOOKING_WINDOW_DAYS. */
export async function portalBookingSlots(
  ctx: PatientPortalContext,
  choice: BookingChoice,
  now: Date = new Date(),
): Promise<BookingSlotsResult> {
  if (!(await allowed(ctx, choice))) return { ok: false, reason: "invalid" };
  const slots = await freeHours(choice, now);
  return { ok: true, slots: slots.map((s) => ({ startsAt: new Date(s.startsAt) })) };
}

const freeHours = (choice: BookingChoice, now: Date) =>
  listSlots({
    practiceId: choice.practiceId,
    visitTypeId: choice.visitTypeId,
    physicianId: choice.physicianId,
    from: now,
    to: new Date(now.getTime() + BOOKING_WINDOW_DAYS * 86_400_000),
  });

export type PortalBookingResult =
  | { ok: true; appointmentId: string }
  | { ok: false; reason: "invalid" | "unavailable" };

export async function bookFromPortal(
  ctx: PatientPortalContext,
  choice: BookingChoice & { startsAt: string },
  now: Date = new Date(),
  deps: BookingDeps = {},
): Promise<PortalBookingResult> {
  if (!(await allowed(ctx, choice))) return { ok: false, reason: "invalid" };
  // Only an hour the page offers: the funnel itself books any time.
  const wanted = new Date(choice.startsAt).getTime();
  const free = Number.isNaN(wanted) ? [] : await freeHours(choice, now);
  if (!free.some((s) => new Date(s.startsAt).getTime() === wanted)) return { ok: false, reason: "unavailable" };

  const booked = await bookAppointmentForContext(
    systemPracticeContext(choice.practiceId),
    {
      visitTypeId: choice.visitTypeId,
      physicianId: choice.physicianId,
      startsAt: new Date(wanted),
      patient: { patientId: choice.patientId },
      channel: "portal",
    },
    deps,
  );
  // Taken in the meantime (the database refuses a double booking).
  if (!booked.ok) return { ok: false, reason: booked.error.code === "CONFLICT" ? "unavailable" : "invalid" };
  await logAccess({
    actorClerkId: ctx.clerkUserId,
    practiceId: choice.practiceId,
    patientId: choice.patientId,
    action: "appointment_portal_book.write",
    resourceTable: "tier1.appointments",
    resourceId: booked.appointmentId,
  });
  // The cabinet hears about it in the bell (#180). Best-effort.
  await recordPatientEvent({
    practiceId: choice.practiceId,
    kind: "portal_booked",
    physicianId: choice.physicianId,
    patientId: choice.patientId,
    detail: { appointmentId: booked.appointmentId, startsAt: new Date(wanted).toISOString() },
  });
  return { ok: true, appointmentId: booked.appointmentId };
}
