import { and, eq, sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, visitTypes } from "@/lib/db/tier1/schema";
import { upsertUserAccountForPatient } from "@/features/accounts/server/user-accounts";
import { assignForAppointment } from "@/features/onboarding/server/assign";
import { moveFormsDue, revokeFormsForCancelled } from "@/features/onboarding/server/appointment-forms";
import { listSlots, type Slot } from "@/features/schedule/server/slots";
import { pickPatientRecord } from "@/features/schedule/patientMatch";
import { splitPatientName } from "@/lib/patient-name";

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
export type AppointmentChannel = "whatsapp" | "phone_ai" | "staff" | "portal";

export type CalendarPhysician = {
  id: string;
  name: string;
  // Drives quick-book eligibility (visit type specialty must match).
  specialty: string | null;
};

export type CalendarVisitType = {
  id: string;
  name: string;
  specialty: string;
  durationMin: number;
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
  physician: CalendarPhysician;
};

export type CancelledAppointment = {
  id: string;
  startsAt: string;
  physicianId: string;
};

export type ScheduleFailure = {
  ok: false;
  error: {
    code: "VALIDATION" | "CONFLICT" | "GONE" | "FORBIDDEN";
    message: string;
    // On a double-booking CONFLICT: the next free slots for that physician,
    // so the UI's conflict toast can propose alternatives (TASK-048).
    alternatives?: Slot[];
  };
};

function failure(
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
      physician: physicianById.get(r.physicianId) ?? {
        id: r.physicianId,
        name: "Medic",
        specialty: null,
      },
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

// ── Booking ─────────────────────────────────────────────────────────────────

// Keep + and digits; "0722 123 456" ≡ "0722-123-456". Not full E.164
// canonicalisation — national vs +40 prefixes stay distinct on purpose (we
// never guess a country code for a hand-typed number).
export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, "");
}

// Romanian mobiles arrive in two spellings of the same number — national
// ("07…", staff typing) and E.164 ("+407…", the WhatsApp channel). Lookups
// must try both; storage and locks use the canonical E.164 form. Non-RO
// shapes stay as entered (never guess a country code).
export function roPhoneVariants(phone: string): string[] {
  const p = normalizePhone(phone);
  const variants = new Set([p]);
  if (/^\+40\d{9}$/.test(p)) variants.add(`0${p.slice(3)}`);
  if (/^07\d{8}$/.test(p)) variants.add(`+4${p}`);
  return [...variants];
}

// Outbound WhatsApp needs E.164; converts the national RO shape, passes
// through anything already-international, refuses the rest.
export function toRoE164(phone: string): string | null {
  const p = normalizePhone(phone);
  if (p.startsWith("+")) return p;
  if (/^07\d{8}$/.test(p)) return `+4${p}`;
  return null;
}

// Resolve a patient by phone within the practice-visible set, creating a
// tier2 stub for an unknown number (PRD: booking from an unknown phone).
/** Who a receptionist booking is for, beyond the name. */
export type BookingPatient = {
  name: string;
  phone: string;
  verifiedPatientId?: string;
  /**
   * Receptionist bookings: the record on this phone must also carry the
   * confirmed NAME, else a new record is made (patientMatch.ts). Staff
   * bookings leave it unset and keep matching by phone.
   */
  matchName?: boolean;
  /** Booked by someone else (a parent, a son): a new record gets these. */
  dependent?: {
    dateOfBirth?: string;
    guardian?: { name: string | null; relation: string; phone: string } | null;
  };
};

async function resolvePatient(
  ctx: PracticeContext,
  patient: BookingPatient,
): Promise<{ id: string } | ScheduleFailure> {
  const raw = normalizePhone(patient.phone);
  const name = patient.name.trim();
  if (!name) return failure("VALIDATION", "Numele pacientului este obligatoriu.");
  if (!/^\+?\d{6,15}$/.test(raw)) {
    return failure("VALIDATION", "Număr de telefon invalid.");
  }
  // Store + lock the canonical E.164 spelling; look up under BOTH spellings
  // so a staff-typed "07…" and the WhatsApp "+407…" resolve to one patient.
  const phone = toRoE164(raw) ?? raw;
  const variants = roPhoneVariants(raw);

  // Returning patient verified on a NEW number (reception spec §3.2): the
  // verification (old number + name + birth year) happened server-side at
  // stage time — here we only link: point the record at the number the
  // patient is actually reachable on. phone_hash is generated from phone, so
  // the lookup hash follows automatically. The stored NAME is never touched:
  // a verified record outranks a spoken name.
  if (patient.verifiedPatientId) {
    const linked = await runWithAuditedPracticeContext(
      ctx,
      {
        action: "patient.write",
        resourceTable: "tier2.patients",
        patientId: patient.verifiedPatientId,
      },
      async (tx) =>
        (await tx.execute(sql`
          update tier2.patients
          set phone = ${phone}
          where id = ${patient.verifiedPatientId}
          returning id
        `)) as unknown as { id: string }[],
    );
    if (linked.length === 0) {
      return failure("GONE", "Pacientul nu a fost găsit.");
    }
    return { id: linked[0].id };
  }

  // Lookup + create-if-missing in ONE audited transaction. phone is a shared
  // contact key (a family shares a number), not an identity, so there is no
  // unique constraint to lean on — instead a xact-scoped advisory lock keyed
  // on (practice, phone) serializes concurrent bookings of the same unknown
  // number: the loser blocks until the winner commits, then its re-check
  // SELECT (READ COMMITTED → fresh snapshot) sees the winner's row and
  // returns it instead of inserting a duplicate stub. The lock must share the
  // transaction with the insert; a xact lock released at tx-commit gives no
  // protection across two separate transactions.
  const id = crypto.randomUUID();
  const resolved = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patients", patientId: id },
    async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`${ctx.practiceId}:${phone}`}))`,
      );
      const found = (await tx.execute(sql`
        select id, full_name, clerk_user_id, cnp, date_of_birth
        from tier2.patients
        where phone in (${sql.join(variants.map((v) => sql`${v}`), sql`, `)})
        order by created_at
      `)) as unknown as {
        id: string;
        full_name: string;
        clerk_user_id: string | null;
        cnp: string | null;
        date_of_birth: string | null;
      }[];
      const dob = patient.dependent?.dateOfBirth ?? null;
      if (patient.matchName) {
        // Receptionist booking: the named person, or a new record — never
        // someone else's record and never a rename.
        const match = pickPatientRecord(found, name, dob);
        if (match) {
          if (dob) {
            await tx.execute(sql`
              update tier2.patients set date_of_birth = ${dob}::date
              where id = ${match} and date_of_birth is null
            `);
          }
          return { id: match, created: false };
        }
      } else if (found.length > 0) {
        const existing = found[0];
        // A phone matches a record whose name differs from the one the
        // patient just CONFIRMED. Two cases, deliberately different:
        //   * bare unclaimed stub (no account, no CNP, no birth date) — its
        //     name was itself only an earlier booking artifact, so the
        //     freshly confirmed name is strictly better evidence. Update.
        //     (Live 2026-07-28: a week-old stub named "John Smith" swallowed
        //     every later booking from that phone, silently overriding the
        //     read-back the patient agreed to.)
        //   * claimed or clinical record — a registered identity outranks a
        //     spoken name (a family member calling from a shared phone must
        //     not rename the record holder). Keep the stored name.
        const bareStub =
          !existing.clerk_user_id && !existing.cnp && !existing.date_of_birth;
        const differs =
          existing.full_name.trim().toLowerCase() !== name.toLowerCase();
        if (bareStub && differs) {
          // Set the PARTS, not full_name: the 0053 trigger fires on those and
          // rewrites full_name, so a rename can't leave the split fields
          // pointing at the previous booking's name.
          const renamed = splitPatientName(name);
          await tx.execute(sql`
            update tier2.patients
            set first_name = ${renamed.firstName}, family_name = ${renamed.familyName}
            where id = ${existing.id}
          `);
        }
        return { id: existing.id, created: false };
      }
      // App-generated id, NO RETURNING: with FORCE RLS, INSERT ... RETURNING
      // evaluates the SELECT policy, and patient_visible() cannot see the row
      // being inserted inside the same statement's snapshot — it would refuse.
      // A spoken name is often a single token ("Ion") — family_name stays
      // NULL for those, which is why the 0053 parts are nullable. Staff
      // completes the stub from the patient record.
      const parts = splitPatientName(name);
      // A minor booked by a parent carries the parent as legal guardian.
      const guardian = patient.dependent?.guardian ?? null;
      await tx.execute(sql`
        insert into tier2.patients
          (id, first_name, family_name, full_name, phone, created_by_practice_id,
           date_of_birth, legal_guardian)
        values (${id}, ${parts.firstName}, ${parts.familyName}, ${name}, ${phone},
                ${ctx.practiceId}, ${dob}::date,
                ${guardian ? JSON.stringify(guardian) : null}::jsonb)
      `);
      return { id, created: true };
    },
  );

  // Mirror the new patient's NON-MEDICAL fields into the tier1 account
  // directory so the person immediately has a platform-visible account.
  // Best-effort (tier1, separate connection): must never fail the booking.
  if (resolved.created) {
    try {
      await upsertUserAccountForPatient({
        patientRef: resolved.id,
        fullName: name,
        phone,
      });
    } catch (err) {
      console.error("user_accounts dual-write failed", err);
    }
  }

  return { id: resolved.id };
}

export async function bookAppointmentForContext(
  ctx: PracticeContext,
  params: {
    visitTypeId: string;
    physicianId: string;
    startsAt: Date | string;
    patient: BookingPatient;
    channel: AppointmentChannel;
  },
): Promise<{ ok: true; appointmentId: string } | ScheduleFailure> {
  const startsAt = new Date(params.startsAt);
  if (Number.isNaN(startsAt.getTime())) {
    return failure("VALIDATION", "Data programării este invalidă.");
  }

  // The FK on physician_id doesn't check the practice — the app must:
  // physician belongs to OUR practice and is a physician; visit type is OURS
  // and active. Booking in the past is a typo, not a workflow.
  const [vt] = await db1
    .select({ durationMin: visitTypes.durationMin, active: visitTypes.active })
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
    .select({ id: members.id })
    .from(members)
    .where(
      and(
        eq(members.id, params.physicianId),
        eq(members.practiceId, ctx.practiceId),
        eq(members.role, "physician"),
      ),
    );
  if (!doc) return failure("GONE", "Medicul nu există în acest cabinet.");
  if (startsAt.getTime() < Date.now() - 60_000) {
    return failure("VALIDATION", "Nu se poate programa în trecut.");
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
      })
      .returning({ id: appointments.id });

    // 🔴 W9 / audit X-4 — THE ASSIGNMENT ENGINE RUNS HERE, IN THE FUNNEL.
    //
    // Intake tokens used to be issued on the WhatsApp/voice path alone
    // (reception/server/messages.ts:328), so a staff- or assistant-booked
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
      contact: { phone: params.patient.phone },
    }).catch((err: unknown) => {
      console.error(
        `[schedule] form assignment failed for appointment ${row.id}:`,
        err instanceof Error ? err.message : err,
      );
    });

    return { ok: true, appointmentId: row.id };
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
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.id, physicianId),
          eq(members.practiceId, ctx.practiceId),
          eq(members.role, "physician"),
        ),
      );
    if (!doc) return failure("GONE", "Medicul nu există în acest cabinet.");
  }

  // A drag preserves the appointment's own duration (it may have been booked
  // on an older visit-type duration — the record wins, not the config).
  const durationMs =
    new Date(appt.endsAt).getTime() - new Date(appt.startsAt).getTime();
  const endsAt = new Date(startsAt.getTime() + durationMs);

  try {
    await db1
      .update(appointments)
      .set({
        startsAt,
        endsAt,
        physicianId,
        rescheduledAt: new Date(),
        rescheduleCount: sql`${appointments.rescheduleCount} + 1`,
      })
      .where(
        and(
          eq(appointments.id, params.appointmentId),
          eq(appointments.practiceId, ctx.practiceId),
        ),
      );
    await moveFormsDue(ctx.practiceId, params.appointmentId, startsAt);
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
): Promise<{ ok: true } | ScheduleFailure> {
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
