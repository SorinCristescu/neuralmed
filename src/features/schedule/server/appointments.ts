import { and, desc, eq, sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, visitTypes } from "@/lib/db/tier1/schema";
import type { FormsCounts } from "@/features/onboarding/formsReadiness";
import { assignForAppointment, readinessForAppointments } from "@/features/onboarding/server/assign";
import { moveFormsDue, revokeFormsForCancelled } from "@/features/onboarding/server/appointment-forms";
import { listSlots, type Slot } from "@/features/schedule/server/slots";
import { sendAppointmentConfirmation } from "@/features/schedule/server/confirmation";
import { sendAppointmentCancelled, sendAppointmentMoved } from "@/features/schedule/server/appointment-change";
import { resetTeleconsultSession } from "@/features/telemedicine/server/session-reset";
import { pushAppointmentEvent } from "@/features/schedule/server/appointment-push";
import { videoBookingRefusal } from "@/features/telemedicine/server/booking-guard";
import type { PushSender } from "@/features/notifications/server/push";
import type { PatientEmailSender } from "@/features/notifications/server/patient-email";
import { sameFullName, type MatchReason } from "@/features/patients/match";
import {
  fillMissingEmail,
  INVALID_PHONE,
  registerPatient,
  type NewPerson,
  type PatientCandidate,
} from "@/features/patients/server/identity";
import { proposeIdentityChange } from "@/features/patients/server/proposals";
import { toE164 } from "@/lib/phone";

// Appointment CRUD (TASK-047, PRD § API — schedule.*). Appointments are
// tier1 (non-PHI) with an OPAQUE patient_ref; the ONLY tier2 touches here are
// (a) resolving patient display names for the staff calendar and (b) patient
// resolution at booking time (lookup by phone → create a stub if unknown) —
// both through the audited RLS path. tier1 has no FORCE RLS, so every tier1
// query scopes by ctx.practiceId.

export type AppointmentStatus =
  | "booked"
  | "confirmed"
  | "completed"
  | "no_show"
  | "cancelled";
export type AppointmentChannel = "whatsapp" | "phone_ai" | "staff" | "portal" | "direct";

export type CalendarPhysician = {
  id: string;
  name: string;
  // Drives quick-book eligibility (visit type specialty must match).
  specialty: string | null;
  // Still drawn on the agenda with their existing appointments, but never
  // offered for a new booking or as the target of a move (#178).
  suspended?: boolean;
};

export type CalendarVisitType = {
  id: string;
  name: string;
  specialty: string;
  durationMin: number;
  /** «video»: a Teleconsultație (#252); absent means in the cabinet. */
  modality?: "office" | "video";
};

export type CalendarAppointment = {
  id: string;
  startsAt: string; // ISO instant
  endsAt: string;
  patientName: string;
  patientRef: string;
  /** For the reception's confirmation call; null when the record has none. */
  patientPhone: string | null;
  /** Moved at least once since it was booked (0079). */
  rescheduled: boolean;
  visitTypeId: string;
  visitTypeName: string;
  status: AppointmentStatus;
  channel: AppointmentChannel;
  /** «video»: a Teleconsultație (#252); absent means in the cabinet. */
  modality?: "office" | "video";
  physician: CalendarPhysician;
  /**
   * The forms' state for the card (#106): counts from readinessForAppointments,
   * zero when none were assigned. Null when unknown (the read failed, or the
   * year view, which draws no cards): "we do not know" must not read as
   * "nothing to fill".
   */
  forms: FormsCounts | null;
};

export type CancelledAppointment = {
  id: string;
  startsAt: string;
  physicianId: string;
};

export type ScheduleFailure = {
  ok: false;
  error: {
    code: "VALIDATION" | "CONFLICT" | "GONE" | "FORBIDDEN" | "CONFIRM_PATIENT";
    message: string;
    // On a double-booking CONFLICT: the next free slots for that physician,
    // so the UI's conflict toast can propose alternatives (TASK-048).
    alternatives?: Slot[];
    // CONFIRM_PATIENT (spec #1, D2/D4): the phone belongs to someone else, or
    // several records carry the name; the person booking chooses.
    candidates?: PatientCandidate[];
    reason?: MatchReason;
  };
};

/** A booking made: the appointment, the record it went on, and whether the confirmation e-mail left. */
export type BookingResult =
  | {
      ok: true;
      appointmentId: string;
      patientId: string;
      notice?: string;
      confirmationEmailed?: boolean;
      /** The booking registered the patient: a new Fișă, not one found. */
      patientCreated?: boolean;
    }
  | ScheduleFailure;

/** What the funnel (booking, move, cancellation) sends through; tests pass a mailbox that collects. */
export type BookingDeps = { email?: PatientEmailSender; push?: PushSender };

export function failure(
  code: ScheduleFailure["error"]["code"],
  message: string,
  alternatives?: Slot[],
): ScheduleFailure {
  return { ok: false, error: { code, message, alternatives } };
}

// uuid[] literal for raw SQL inside a tier2 tx — a plain JS array mis-binds
// through postgres.js (same issue textArray solves in confirm.ts).
function uuidArray(values: string[]) {
  return sql`ARRAY[${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )}]::uuid[]`;
}

// The DB refuses overlapping live appointments per physician (0015). The
// PG error class is exclusion_violation (23P01); the message carries the
// constraint name. Walk the drizzle wrapper's cause chain.
function isDoubleBooking(err: unknown): boolean {
  let e: unknown = err;
  while (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/appointments_no_double_booking|23P01/i.test(msg)) return true;
    const code = (e as { code?: string }).code;
    if (code === "23P01") return true;
    e = e instanceof Error ? e.cause : undefined;
  }
  return false;
}

// Next free slots for the physician on/after the requested time — the
// "alternative proposal" the PRD asks for when a slot is lost to a race.
async function alternativesFor(
  ctx: PracticeContext,
  params: { physicianId: string; visitTypeId: string; wanted: Date },
): Promise<Slot[]> {
  try {
    const dayStart = new Date(params.wanted);
    const searchEnd = new Date(dayStart.getTime() + 7 * 24 * 3600_000);
    const slots = await listSlots({
      practiceId: ctx.practiceId,
      visitTypeId: params.visitTypeId,
      from: dayStart,
      to: searchEnd,
      physicianId: params.physicianId,
    });
    return slots.slice(0, 3);
  } catch {
    return []; // alternatives are best-effort — never mask the CONFLICT
  }
}

// A suspended physician (#178) keeps the appointments they have; they get no new ones.
const SUSPENDED_PHYSICIAN = "Medicul este suspendat și nu primește programări noi. Alegeți alt medic.";

// ── Calendar read ───────────────────────────────────────────────────────────

export async function listCalendarDataForContext(
  ctx: PracticeContext,
  params: { from: Date | string; to: Date | string },
): Promise<
  | {
      ok: true;
      physicians: CalendarPhysician[];
      visitTypes: CalendarVisitType[];
      appointments: CalendarAppointment[];
      /** Cancelled appointments in the window — counted, never drawn. */
      cancelled: CancelledAppointment[];
    }
  | ScheduleFailure
> {
  const from = new Date(params.from);
  const to = new Date(params.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || !(from < to)) {
    return failure("VALIDATION", "Interval de date invalid.");
  }
  // Year view fetches a whole year; anything beyond that is a caller bug.
  if ((to.getTime() - from.getTime()) / 86_400_000 > 400) {
    return failure("VALIDATION", "Intervalul cerut este prea mare.");
  }

  const physicians = await db1
    .select({
      id: members.id,
      name: members.displayName,
      specialty: members.specialty,
      suspended: sql<boolean>`${members.status} = 'suspended'`,
    })
    .from(members)
    .where(
      and(eq(members.practiceId, ctx.practiceId), eq(members.role, "physician")),
    )
    .orderBy(members.displayName);

  const types = await db1
    .select({
      id: visitTypes.id,
      name: visitTypes.name,
      specialty: visitTypes.specialty,
      durationMin: visitTypes.durationMin,
      modality: sql<"office" | "video">`${visitTypes.modality}`,
    })
    .from(visitTypes)
    .where(
      and(eq(visitTypes.practiceId, ctx.practiceId), eq(visitTypes.active, true)),
    )
    .orderBy(visitTypes.name);

  // Live appointments in the window (cancelled ones vanish from the calendar).
  // Capped defensively; a v1 clinic stays far under this.
  const rows = await db1
    .select({
      id: appointments.id,
      physicianId: appointments.physicianId,
      visitTypeId: appointments.visitTypeId,
      patientRef: appointments.patientRef,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      status: appointments.status,
      channel: appointments.channel,
      modality: appointments.modality,
      visitTypeName: visitTypes.name,
      rescheduleCount: appointments.rescheduleCount,
    })
    .from(appointments)
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        sql`${appointments.startsAt} < ${to.toISOString()}`,
        sql`${appointments.endsAt} > ${from.toISOString()}`,
        sql`${appointments.status} <> 'cancelled'`,
      ),
    )
    .orderBy(appointments.startsAt)
    .limit(5000);

  const cancelledRows = await db1
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      physicianId: appointments.physicianId,
    })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        sql`${appointments.startsAt} < ${to.toISOString()}`,
        sql`${appointments.endsAt} > ${from.toISOString()}`,
        eq(appointments.status, "cancelled"),
      ),
    )
    .limit(5000);

  // Patient display names: ONE audited tier2 read for the whole batch. RLS
  // only returns practice-visible patients; anything else renders masked.
  const refs = [...new Set(rows.map((r) => r.patientRef))];
  const nameByRef = new Map<string, string>();
  const phoneByRef = new Map<string, string | null>();
  if (refs.length > 0) {
    const patients = await runWithAuditedPracticeContext(
      ctx,
      { action: "patient.read", resourceTable: "tier2.patients" },
      async (tx) =>
        (await tx.execute(sql`
          select id, full_name, phone from tier2.patients
          where id = any(${uuidArray(refs)})
        `)) as unknown as { id: string; full_name: string; phone: string | null }[],
    );
    for (const p of patients) {
      nameByRef.set(p.id, p.full_name);
      phoneByRef.set(p.id, p.phone);
    }
  }

  const physicianById = new Map(physicians.map((p) => [p.id, p]));

  // The forms on each card (#106). Best effort, after the appointments: the
  // calendar must draw even when the paperwork lookup fails. Only for a
  // window with cards to draw (a month at most), not the year view.
  const withCards = (to.getTime() - from.getTime()) / 86_400_000 <= 45;
  const formsByAppointment =
    withCards && rows.length > 0
      ? await readinessForAppointments(
          ctx.practiceId,
          rows.map((r) => r.id),
        )
          .then((list) => new Map(list.map((r) => [r.appointmentRef, r])))
          .catch(() => null)
      : null;
  const formsOf = (id: string): FormsCounts | null => {
    if (!formsByAppointment) return null;
    const r = formsByAppointment.get(id);
    return r ? { pending: r.pending, inOfficeOnly: r.inOfficeOnly, total: r.total } : { pending: 0, inOfficeOnly: 0, total: 0 };
  };

  return {
    ok: true,
    physicians,
    visitTypes: types,
    appointments: rows.map((r) => ({
      id: r.id,
      startsAt: new Date(r.startsAt).toISOString(),
      endsAt: new Date(r.endsAt).toISOString(),
      patientName: nameByRef.get(r.patientRef) ?? "Pacient",
      patientRef: r.patientRef,
      patientPhone: phoneByRef.get(r.patientRef) ?? null,
      rescheduled: r.rescheduleCount > 0,
      visitTypeId: r.visitTypeId,
      visitTypeName: r.visitTypeName,
      status: r.status as AppointmentStatus,
      channel: r.channel as AppointmentChannel,
      modality: r.modality === "video" ? "video" : "office",
      physician: physicianById.get(r.physicianId) ?? {
        id: r.physicianId,
        name: "Medic",
        specialty: null,
      },
      forms: formsOf(r.id),
    })),
    cancelled: cancelledRows.map((c) => ({
      id: c.id,
      startsAt: new Date(c.startsAt).toISOString(),
      physicianId: c.physicianId,
    })),
  };
}

// ── Providers ───────────────────────────────────────────────────────────────

// PRD § API — schedule.listProviders: resolve "any cardiologist" or a named
// doctor to physicianId(s). tier1, non-PHI; used by the reception agent
// (TASK-051) and staff UIs alike.
export async function listProviders(params: {
  practiceId: string;
  specialty?: string;
}): Promise<{ physicianId: string; name: string; specialty: string | null }[]> {
  const rows = await db1
    .select({
      physicianId: members.id,
      name: members.displayName,
      specialty: members.specialty,
    })
    .from(members)
    .where(
      and(
        eq(members.practiceId, params.practiceId),
        eq(members.role, "physician"),
        eq(members.status, "active"),
        // Case-insensitive: the reception agent passes free text and a
        // casing mismatch must not report "no such doctor".
        ...(params.specialty
          ? [sql`lower(${members.specialty}) = lower(${params.specialty})`]
          : []),
      ),
    )
    .orderBy(members.displayName);
  return rows;
}

/** One appointment on a patient's record: what reception may see (spec #1, D19). */
export type PatientAppointment = {
  id: string;
  startsAt: string;
  status: AppointmentStatus;
  channel: AppointmentChannel;
  visitTypeName: string;
  physicianName: string;
};

/**
 * The patient's appointments in this cabinet, newest first. Times, visit
 * type, physician and status only — the reason for the visit lives in the
 * clinical record, not here.
 */
export async function listPatientAppointmentsForContext(
  ctx: PracticeContext,
  patientId: string,
): Promise<PatientAppointment[]> {
  const rows = await db1
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      status: appointments.status,
      channel: appointments.channel,
      visitTypeName: visitTypes.name,
      physicianName: members.displayName,
    })
    .from(appointments)
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .where(and(eq(appointments.practiceId, ctx.practiceId), eq(appointments.patientRef, patientId)))
    .orderBy(desc(appointments.startsAt))
    .limit(50);
  return rows.map((r) => ({
    ...r,
    startsAt: r.startsAt.toISOString(),
    status: r.status as AppointmentStatus,
    channel: r.channel as AppointmentChannel,
    physicianName: r.physicianName ?? "Medic",
  }));
}

// ── Booking ─────────────────────────────────────────────────────────────────

/** Booked by someone else (a parent, a son): a new record gets these. */
export type BookingDependent = {
  dateOfBirth?: string;
  guardian?: NewPerson["guardian"];
};

/**
 * Who a booking is for: a patient chosen in the calendar, or a person to find
 * or register by Potrivirea pacientului (features/patients/server/matching).
 */
export type BookingPatient =
  | {
      patientId: string;
      /**
       * «Da, e aceeași persoană» (#75): what the desk typed for the new
       * patient, filled in only where the record has nothing.
       */
      email?: string | null;
      noEmailReason?: string | null;
    }
  | (NewPerson & {
      /**
       * Reception AI, a returning patient verified on a NEW number (reception
       * spec §3.2): the record to link, checked server-side at stage time.
       */
      verifiedPatientId?: string;
      /**
       * "ask" when a person is booking and can choose (the calendar). Left
       * out, "create": the paths with nobody to ask (reception AI, tests).
       */
      whenUnsure?: "ask" | "create";
      /** The person booking said: a new patient on the same number. */
      confirmedNew?: boolean;
      /**
       * Reception AI: records a returning patient claimed but could not be
       * verified as (spec #1, D2.4) — a new record is flagged Posibil
       * duplicat against them.
       */
      possibleDuplicateOf?: string[];
    });

async function resolvePatient(
  ctx: PracticeContext,
  patient: BookingPatient,
): Promise<{ id: string; notice?: string; newPhone?: string; created?: true } | ScheduleFailure> {
  if ("patientId" in patient) {
    // Chosen from the cabinet's own list; RLS hides any other cabinet's.
    const [row] = await runWithAuditedPracticeContext(
      ctx,
      { action: "patient.read", resourceTable: "tier2.patients", patientId: patient.patientId },
      async (tx) =>
        (await tx.execute(sql`
          select id from tier2.patients where id = ${patient.patientId}
        `)) as unknown as { id: string }[],
    );
    if (!row) return failure("GONE", "Pacientul nu a fost găsit.");
    await fillMissingEmail(ctx, row.id, patient);
    return { id: row.id };
  }

  if (patient.verifiedPatientId) {
    // The verification (old number + name + birth year) happened at stage
    // time. The appointment goes on that record; the number it came from is
    // never written over the record's phone (spec #1, D11) — it becomes a
    // Propunere de modificare the cabinet accepts.
    const phone = toE164(patient.phone);
    if (!phone) return failure("VALIDATION", INVALID_PHONE);
    const [found] = await runWithAuditedPracticeContext(
      ctx,
      { action: "patient.read", resourceTable: "tier2.patients", patientId: patient.verifiedPatientId },
      async (tx) =>
        (await tx.execute(sql`
          select id from tier2.patients where id = ${patient.verifiedPatientId}
        `)) as unknown as { id: string }[],
    );
    if (!found) return failure("GONE", "Pacientul nu a fost găsit.");
    // Proposed once the appointment exists (bookAppointmentForContext).
    return { id: found.id, newPhone: phone };
  }

  const result = await registerPatient(ctx, patient, {
    whenUnsure: patient.whenUnsure ?? "create",
    confirmedNew: patient.confirmedNew,
    possibleDuplicateOf: patient.possibleDuplicateOf,
  });
  switch (result.kind) {
    case "invalid":
      return failure("VALIDATION", result.message);
    case "ask":
      return {
        ok: false,
        error: {
          code: "CONFIRM_PATIENT",
          message: result.message,
          candidates: result.candidates,
          reason: result.reason,
        },
      };
    case "existing":
      if (patient.whenUnsure === "ask") await fillMissingEmail(ctx, result.id, patient);
      // The CNP decides (D2): the visit goes on the record that holds it,
      // even under another typed name — and the person booking is told.
      return result.matchedBy === "cnp" && !sameFullName(result.patient.fullName, patient.name)
        ? {
            id: result.id,
            notice: `Programat pe fișa existentă a pacientului ${result.patient.fullName} (același CNP).`,
          }
        : { id: result.id };
    case "created":
      return { id: result.id, created: true };
  }
}

export async function bookAppointmentForContext(
  ctx: PracticeContext,
  params: {
    visitTypeId: string;
    physicianId: string;
    startsAt: Date | string;
    patient: BookingPatient;
    channel: AppointmentChannel;
    /** «Trimite formularele»: off, the forms are assigned but no invitation goes out. */
    sendForms?: boolean;
  },
  deps: BookingDeps = {},
): Promise<BookingResult> {
  const startsAt = new Date(params.startsAt);
  // Venit direct (spec #1, D7): the patient is at the desk. The appointment is
  // confirmed (never a no-show) and nothing is sent, no confirmation e-mail
  // either; the forms wait for the QR or the tablet.
  const direct = params.channel === "direct";
  if (Number.isNaN(startsAt.getTime())) {
    return failure("VALIDATION", "Data programării este invalidă.");
  }

  // The FK on physician_id doesn't check the practice — the app must:
  // physician belongs to OUR practice and is a physician; visit type is OURS
  // and active. Booking in the past is a typo, not a workflow.
  const [vt] = await db1
    .select({ durationMin: visitTypes.durationMin, active: visitTypes.active, modality: visitTypes.modality })
    .from(visitTypes)
    .where(
      and(
        eq(visitTypes.id, params.visitTypeId),
        eq(visitTypes.practiceId, ctx.practiceId),
      ),
    );
  if (!vt || !vt.active) {
    return failure("GONE", "Tipul de vizită nu există sau nu este activ.");
  }
  const [doc] = await db1
    .select({ id: members.id, status: members.status })
    .from(members)
    .where(
      and(
        eq(members.id, params.physicianId),
        eq(members.practiceId, ctx.practiceId),
        eq(members.role, "physician"),
      ),
    );
  if (!doc) return failure("GONE", "Medicul nu există în acest cabinet.");
  if (doc.status === "suspended") return failure("CONFLICT", SUSPENDED_PHYSICIAN);
  if (startsAt.getTime() < Date.now() - 60_000) {
    return failure("VALIDATION", "Nu se poate programa în trecut.");
  }
  // A Teleconsultație (#252): only where and with whom it may be held.
  if (vt.modality === "video") {
    const refusal = await videoBookingRefusal({
      practiceId: ctx.practiceId,
      physicianId: params.physicianId,
      channel: params.channel,
    });
    if (refusal) return failure("VALIDATION", refusal);
  }

  const resolved = await resolvePatient(ctx, params.patient);
  if ("ok" in resolved) return resolved;

  const endsAt = new Date(startsAt.getTime() + vt.durationMin * 60_000);
  try {
    const [row] = await db1
      .insert(appointments)
      .values({
        practiceId: ctx.practiceId,
        physicianId: params.physicianId,
        visitTypeId: params.visitTypeId,
        patientRef: resolved.id,
        startsAt,
        endsAt,
        channel: params.channel,
        modality: vt.modality,
        ...(direct ? { status: "confirmed" as const } : {}),
      })
      .returning({ id: appointments.id });

    // 🔴 W9 / audit X-4 — THE ASSIGNMENT ENGINE RUNS HERE, IN THE FUNNEL.
    //
    // Intake tokens used to be issued on the reception agent's path alone
    // (the WhatsApp confirmation, since removed), so a staff- or assistant-booked
    // appointment silently never received one. Nothing errored; the patient
    // just never got a form.
    //
    // This is the single write funnel all three policy layers call
    // (schedule/server/actions.ts:57, reception/server/staging.ts:196,
    // assistant/server/confirmActions.ts:85), so placing the engine here means
    // a fourth booking channel inherits assignment BY CONSTRUCTION. Calling it
    // from three call sites instead would be the same bug with more places to
    // forget.
    //
    // ⚠️ Best-effort, and deliberately so. A patient standing at the front
    // desk has an appointment; whether we managed to compute their paperwork
    // is not their problem. The appointment row is the source of truth and
    // assignments are derivable from it, so a failure here is recoverable —
    // a refused booking is not.
    await assignForAppointment({
      practiceId: ctx.practiceId,
      appointmentId: row.id,
      patientId: resolved.id,
      // A patient chosen from the list: the invitation uses the phone and
      // email on their record (assign.ts falls back to them).
      contact: "phone" in params.patient ? { phone: toE164(params.patient.phone) } : undefined,
      invite: direct ? false : (params.sendForms ?? true),
    }).catch((err: unknown) => {
      console.error(
        `[schedule] form assignment failed for appointment ${row.id}:`,
        err instanceof Error ? err.message : err,
      );
    });

    // A returning patient's new number waits as a Propunere de modificare
    // (spec #1, D11). Best effort like the forms above: the appointment is
    // what the patient called for.
    if (resolved.newPhone) {
      await proposeIdentityChange(ctx, resolved.id, { phone: resolved.newPhone }, "reception_ai").catch(
        (err: unknown) =>
          console.error(
            `[schedule] new-number proposal failed for appointment ${row.id}:`,
            err instanceof Error ? err.message : err,
          ),
      );
    }

    // The confirmation e-mail (ticket #69): here, once, for every Canal that
    // books — never for Venit direct, the demo or the reception test cabinet
    // (confirmation.ts decides). It never throws, and a failed send leaves
    // the booking as it is: the sender logs it in the jurnalul emailurilor.
    const confirmationEmailed = await sendAppointmentConfirmation(
      { practiceId: ctx.practiceId, appointmentId: row.id, channel: params.channel },
      deps.email,
    );
    // And the push to the accounts that see the Pacient in the portal (#89).
    await pushAppointmentEvent({ practiceId: ctx.practiceId, appointmentId: row.id, kind: "booked", channel: params.channel }, deps.push);

    return {
      ok: true,
      appointmentId: row.id,
      patientId: resolved.id,
      ...(resolved.notice ? { notice: resolved.notice } : {}),
      confirmationEmailed,
      patientCreated: resolved.created === true,
    };
  } catch (err) {
    if (isDoubleBooking(err)) {
      return failure(
        "CONFLICT",
        "Intervalul tocmai a fost ocupat.",
        await alternativesFor(ctx, {
          physicianId: params.physicianId,
          visitTypeId: params.visitTypeId,
          wanted: startsAt,
        }),
      );
    }
    throw err;
  }
}

// ── Reschedule / cancel ─────────────────────────────────────────────────────

export async function rescheduleAppointmentForContext(
  ctx: PracticeContext,
  params: { appointmentId: string; startsAt: Date | string; physicianId?: string },
  deps: BookingDeps = {},
): Promise<{ ok: true } | ScheduleFailure> {
  const startsAt = new Date(params.startsAt);
  if (Number.isNaN(startsAt.getTime())) {
    return failure("VALIDATION", "Data programării este invalidă.");
  }

  const [appt] = await db1
    .select({
      id: appointments.id,
      status: appointments.status,
      visitTypeId: appointments.visitTypeId,
      physicianId: appointments.physicianId,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      channel: appointments.channel,
    })
    .from(appointments)
    .where(
      and(
        eq(appointments.id, params.appointmentId),
        eq(appointments.practiceId, ctx.practiceId),
      ),
    );
  if (!appt) return failure("GONE", "Programarea nu există.");
  // Frozen states mirror the UI's drag-disabled set: a finalized or missed
  // appointment is a historical record, not a movable slot.
  if (
    appt.status === "cancelled" ||
    appt.status === "completed" ||
    appt.status === "no_show"
  ) {
    return failure("CONFLICT", "Programarea nu mai poate fi mutată.");
  }

  const physicianId = params.physicianId ?? appt.physicianId;
  if (physicianId !== appt.physicianId) {
    const [doc] = await db1
      .select({ id: members.id, status: members.status })
      .from(members)
      .where(
        and(
          eq(members.id, physicianId),
          eq(members.practiceId, ctx.practiceId),
          eq(members.role, "physician"),
        ),
      );
    if (!doc) return failure("GONE", "Medicul nu există în acest cabinet.");
    if (doc.status === "suspended") return failure("CONFLICT", SUSPENDED_PHYSICIAN);
  }

  // A drag preserves the appointment's own duration (it may have been booked
  // on an older visit-type duration — the record wins, not the config).
  const durationMs =
    new Date(appt.endsAt).getTime() - new Date(appt.startsAt).getTime();
  const endsAt = new Date(startsAt.getTime() + durationMs);
  // A new time is reminded again (#52): the stamps were for the old one, and
  // a confirmation was for the old time too, so the patient confirms again
  // (the new memento's «Confirm prezența»). A change of physician at the same time
  // keeps both — no reminder twice, no confirmation lost.
  const timeChanged = startsAt.getTime() !== new Date(appt.startsAt).getTime();

  try {
    await db1
      .update(appointments)
      .set({
        startsAt,
        endsAt,
        physicianId,
        rescheduledAt: new Date(),
        rescheduleCount: sql`${appointments.rescheduleCount} + 1`,
        ...(timeChanged
          ? {
              reminderT24SentAt: null,
              reminderT2SentAt: null,
              reminderT10SentAt: null,
              ...(appt.status === "confirmed" ? { status: "booked" as const } : {}),
            }
          : {}),
      })
      .where(
        and(
          eq(appointments.id, params.appointmentId),
          eq(appointments.practiceId, ctx.practiceId),
        ),
      );
    await moveFormsDue(ctx.practiceId, params.appointmentId, startsAt);
    // A Teleconsultație at a new hour gets a new call (#256): the old
    // session (maybe ended) and its room are forgotten.
    if (timeChanged) await resetTeleconsultSession(params.appointmentId);
    // The move e-mail (ticket #70): the new time and the old one, whoever
    // moved it — only when the time changed; a change of Medic at the same
    // time sends none. Never for Venit direct, the demo or the reception test
    // cabinet (appointment-change.ts); it never throws, and a failed send
    // leaves the move as it is.
    if (timeChanged) {
      await sendAppointmentMoved(
        {
          practiceId: ctx.practiceId,
          appointmentId: params.appointmentId,
          channel: appt.channel as AppointmentChannel,
          previousStartsAt: new Date(appt.startsAt),
        },
        deps.email,
      );
      await pushAppointmentEvent(
        { practiceId: ctx.practiceId, appointmentId: params.appointmentId, kind: "moved", channel: appt.channel as AppointmentChannel },
        deps.push,
      );
    }
    return { ok: true };
  } catch (err) {
    if (isDoubleBooking(err)) {
      return failure(
        "CONFLICT",
        "Medicul are deja o programare în acest interval.",
        await alternativesFor(ctx, {
          physicianId,
          visitTypeId: appt.visitTypeId,
          wanted: startsAt,
        }),
      );
    }
    throw err;
  }
}

export async function cancelAppointmentForContext(
  ctx: PracticeContext,
  params: { appointmentId: string },
  deps: BookingDeps = {},
): Promise<{ ok: true } | ScheduleFailure> {
  const [appt] = await db1
    .select({ status: appointments.status, channel: appointments.channel })
    .from(appointments)
    .where(
      and(
        eq(appointments.id, params.appointmentId),
        eq(appointments.practiceId, ctx.practiceId),
      ),
    );
  if (!appt) return failure("GONE", "Programarea nu există.");
  if (appt.status === "completed") {
    return failure("CONFLICT", "O consultație finalizată nu se poate anula.");
  }

  await db1
    .update(appointments)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(appointments.id, params.appointmentId),
        eq(appointments.practiceId, ctx.practiceId),
      ),
    );
  // Its form link stops: no invitation for an appointment that will not happen.
  await revokeFormsForCancelled(ctx.practiceId, params.appointmentId);
  // The cancellation e-mail (ticket #70), whoever cancelled it: once (not
  // for an already cancelled one). The same exceptions as the confirmation
  // (appointment-change.ts); never throws.
  if (appt.status !== "cancelled") {
    await sendAppointmentCancelled(
      { practiceId: ctx.practiceId, appointmentId: params.appointmentId, channel: appt.channel as AppointmentChannel },
      deps.email,
    );
    await pushAppointmentEvent(
      { practiceId: ctx.practiceId, appointmentId: params.appointmentId, kind: "cancelled", channel: appt.channel as AppointmentChannel },
      deps.push,
    );
  }
  return { ok: true };
}

// Reception confirmed the appointment (a confirmation call, or the patient is
// already at the desk). Only a BOOKED appointment moves; anything else is
// already decided, so a second click or a stale calendar is a no-op rather
// than a regression of a completed or cancelled one.
export async function confirmAppointmentForContext(
  ctx: PracticeContext,
  params: { appointmentId: string },
): Promise<{ ok: true; changed: boolean } | ScheduleFailure> {
  const [appt] = await db1
    .select({ status: appointments.status })
    .from(appointments)
    .where(
      and(
        eq(appointments.id, params.appointmentId),
        eq(appointments.practiceId, ctx.practiceId),
      ),
    );
  if (!appt) return failure("GONE", "Programarea nu există.");
  if (appt.status === "confirmed") return { ok: true, changed: false };
  if (appt.status !== "booked") {
    return failure("CONFLICT", "Doar o programare neconfirmată poate fi confirmată.");
  }

  const updated = await db1
    .update(appointments)
    .set({ status: "confirmed", updatedAt: new Date() })
    .where(
      and(
        eq(appointments.id, params.appointmentId),
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.status, "booked"),
      ),
    )
    .returning({ id: appointments.id });
  return { ok: true, changed: updated.length > 0 };
}
