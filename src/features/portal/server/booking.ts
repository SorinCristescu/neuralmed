import "server-only";

import { recordPatientEvent } from "@/features/notifications/server/center";
import { and, eq, inArray } from "drizzle-orm";

import { bookAppointmentForContext, type BookingDeps } from "@/features/schedule/server/appointments";
import { listSlots } from "@/features/schedule/server/slots";
import { systemPracticeContext } from "@/lib/auth/context";
import { logAccess } from "@/lib/db/audit/log";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices, specialty, visitTypes } from "@/lib/db/tier1/schema";
import { canOfferTeleconsults, requiresPriorVisit, telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { TELECONSULT_INFO_VERSION } from "@/features/telemedicine/info-text";
import { identityGaps, priorVisits, recordAcceptance } from "@/features/telemedicine/server/portal";
import { loadTeleconsultRules } from "@/features/telemedicine/server/specialties";
import { parseTelemedicineTexts } from "@/features/telemedicine/setup";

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

export type BookingPhysician = { id: string; name: string; specialtyName: string | null };
export type BookingVisitType = {
  id: string;
  name: string;
  durationMin: number;
  /** «video»: a Teleconsultație (#252). */
  modality: "office" | "video";
  priceCents: number;
  physicians: BookingPhysician[];
};
export type BookingPractice = {
  id: string;
  name: string;
  visitTypes: BookingVisitType[];
  /** The cabinet's lines for the HG 1133 information; null when it offers no Teleconsultații. */
  teleconsult: { contact: string; support: string } | null;
};
export type BookingPerson = {
  id: string;
  fullName: string;
  relation: PortalPerson["relation"];
  practices: BookingPractice[];
  /** A Teleconsultație needs the CNP first (#252). */
  needsCnp: boolean;
};

/** Who the account may book for, where, and what: only what has something to offer. */
export async function portalBookingOptions(ctx: PatientPortalContext): Promise<BookingPerson[]> {
  const family = await listPortalFamily(ctx);
  const practiceIds = [...new Set(family.flatMap((p) => p.practices.map((c) => c.id)))];
  if (practiceIds.length === 0) return [];

  const video = telemedicineEnabled();
  const types = (
    await db1
      .select({
        id: visitTypes.id,
        practiceId: visitTypes.practiceId,
        name: visitTypes.name,
        durationMin: visitTypes.durationMin,
        specialty: visitTypes.specialty,
        modality: visitTypes.modality,
        priceCents: visitTypes.priceCents,
        onlineBooking: visitTypes.onlineBooking,
      })
      .from(visitTypes)
      .where(and(inArray(visitTypes.practiceId, practiceIds), eq(visitTypes.active, true)))
      .orderBy(visitTypes.name)
  ).filter((t) => (t.modality === "video" ? video : t.onlineBooking)); // a video type is always for the portal
  if (types.length === 0) return [];

  // The slot engine's rule: a Medic of the Cabinet, of the visit type's specialty.
  const doctors = await db1
    .select({
      id: members.id,
      practiceId: members.practiceId,
      name: members.displayName,
      role: members.role,
      status: members.status,
      specialty: members.specialty,
      specialtyName: specialty.nameRo,
      teleconsultEnabled: members.teleconsultEnabled,
      teleconsultTestPassedAt: members.teleconsultTestPassedAt,
    })
    .from(members)
    .leftJoin(specialty, eq(specialty.code, members.specialty))
    .where(and(inArray(members.practiceId, practiceIds), eq(members.role, "physician"), eq(members.status, "active")))
    .orderBy(members.displayName);

  // Teleconsultații (#252): only where the cabinet turned it on and confirmed
  // its texts, only with ready doctors, and — under the Platform's «first
  // consultation in the cabinet» rule — only after a visit there.
  const hasVideo = types.some((t) => t.modality === "video");
  const [rules, cabinets, prior, gaps] = hasVideo
    ? await Promise.all([
        loadTeleconsultRules(),
        db1
          .select({ id: practices.id, enabled: practices.telemedicineEnabled, settings: practices.settings })
          .from(practices)
          .where(inArray(practices.id, practiceIds)),
        priorVisits(family.map((p) => p.id), practiceIds),
        identityGaps(ctx, family.map((p) => p.id)),
      ])
    : [[], [], new Set<string>(), new Set<string>()];
  const teleconsultOf = new Map(
    cabinets.flatMap((c) => {
      const texts = parseTelemedicineTexts(c.settings);
      return c.enabled && texts.confirmedAt ? [[c.id, { contact: texts.contact, support: texts.support }] as const] : [];
    }),
  );

  const offer = (personId: string, practiceId: string): BookingVisitType[] =>
    types
      .filter((t) => t.practiceId === practiceId && (t.modality !== "video" || teleconsultOf.has(practiceId)))
      .map((t) => ({
        id: t.id,
        name: t.name,
        durationMin: t.durationMin,
        modality: t.modality === "video" ? ("video" as const) : ("office" as const),
        priceCents: t.priceCents,
        physicians: doctors
          .filter((d) => d.practiceId === practiceId && d.specialty === t.specialty)
          .filter(
            (d) =>
              t.modality !== "video" ||
              (canOfferTeleconsults({ telemedicineEnabled: true }, d, rules) &&
                (!requiresPriorVisit(d.specialty, rules) || prior.has(`${personId}:${practiceId}`))),
          )
          .map((d) => ({ id: d.id, name: d.name ?? "Medic", specialtyName: d.specialtyName })),
      }))
      .filter((t) => t.physicians.length > 0);

  return family
    .map((p) => ({
      id: p.id,
      fullName: p.fullName,
      relation: p.relation,
      needsCnp: gaps.has(p.id),
      practices: p.practices
        .map((c) => ({ id: c.id, name: c.name, visitTypes: offer(p.id, c.id), teleconsult: teleconsultOf.get(c.id) ?? null }))
        .filter((c) => c.visitTypes.length > 0),
    }))
    .filter((p) => p.practices.length > 0);
}

export type BookingChoice = { patientId: string; practiceId: string; visitTypeId: string; physicianId: string };

/** The choice, when the account may make it; null otherwise. */
async function allowed(ctx: PatientPortalContext, choice: BookingChoice) {
  const options = await portalBookingOptions(ctx);
  const person = options.find((p) => p.id === choice.patientId);
  const visitType = person?.practices.find((c) => c.id === choice.practiceId)?.visitTypes.find((t) => t.id === choice.visitTypeId);
  return visitType?.physicians.some((d) => d.id === choice.physicianId) ? { ...visitType, needsCnp: person!.needsCnp } : null;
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
  | { ok: false; reason: "invalid" | "unavailable" | "consent" | "identity" };

export async function bookFromPortal(
  ctx: PatientPortalContext,
  choice: BookingChoice & {
    startsAt: string;
    /** A Teleconsultație (#252): the HG 1133 information accepted, and the scribe decision. */
    acceptance?: { infoVersion: string; scribeConsent: boolean };
  },
  now: Date = new Date(),
  deps: BookingDeps = {},
): Promise<PortalBookingResult> {
  const visitType = await allowed(ctx, choice);
  if (!visitType) return { ok: false, reason: "invalid" };
  if (visitType.modality === "video") {
    if (visitType.needsCnp) return { ok: false, reason: "identity" };
    if (choice.acceptance?.infoVersion !== TELECONSULT_INFO_VERSION) return { ok: false, reason: "consent" };
  }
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
  // The acceptance the patient gave before booking (#252). If it fails to
  // save, the Programare page asks for it again before the call.
  if (visitType.modality === "video" && choice.acceptance) {
    await recordAcceptance(
      ctx,
      {
        appointmentId: booked.appointmentId,
        patientId: choice.patientId,
        infoVersion: choice.acceptance.infoVersion,
        scribeConsent: choice.acceptance.scribeConsent,
      },
      now,
    );
  }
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
