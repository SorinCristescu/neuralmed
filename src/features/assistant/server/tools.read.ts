import "server-only";

import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { sql, type SQL } from "drizzle-orm";

import {
  assistantClinicalContext,
  type ClinicalContext,
} from "@/features/assistant/server/clinicalContext";
import { listInvoices } from "@/features/billing/server/invoiceViews";
import { listPatientLabResultsForContext } from "@/features/lab/server/results";
import { FOLLOWUP_IN_PORTAL_RO } from "@/features/portal/comesInPortal";
import { patientNameFilter } from "@/features/patients/server/identity";
import { listSlots } from "@/features/schedule/server/slots";
import { getReviewQueueForContext } from "@/features/scribe/server/queue";
import { ageYears } from "@/lib/age";
import { addAppDays, appDayKey, appDayOf, appDayStart } from "@/lib/datetime";
import { parseModelInstant } from "@/lib/modelInstant";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// Assistant read toolset (TASK-100, spec §3.2). Every tool is
// context-explicit and physician-scoped STRUCTURALLY: tier1 reads filter on
// ctx.memberId; tier2 reads run through the audited session layer under the
// physician's RLS. The agent physically cannot widen this — no prompt
// reaches the scoping.
//
// IDENTITY-DATA RULE (product decision, 2026-07-29): the assistant answers
// clinical and organisational questions but never discloses a patient's
// contact/identity data — phone, email, CNP, address, birth date. Enforced
// structurally at THIS boundary: sanitizeClinicalContext strips those fields
// before any tool result reaches the model, so the model cannot leak what it
// never receives. (Age in years survives — clinically useful, not an
// identifier.) The prompt restates the rule only so the assistant can explain
// WHERE the data lives (the patient record) instead of appearing broken.

const DAY_MS = 86_400_000;

// Human-readable Bucharest time beside every ISO stamp the model is expected
// to READ OUT. The ISO forms are UTC and models reliably botch UTC→local
// conversion (a 09:00 appointment was announced as "06:00"); pre-formatting
// removes the arithmetic instead of prompting around it. ISO stays for cards
// and machine use.
const localRo = (at: string | Date) =>
  new Date(at).toLocaleString("ro-RO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Bucharest",
  });

const localDateRo = (at: string | Date) =>
  new Date(at).toLocaleDateString("ro-RO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

// Model-facing view of the clinical context: identity fields removed, DOB
// collapsed to age. Exported for unit tests — the invariant matters more
// than the plumbing.
export type SanitizedClinicalContext = {
  source: ClinicalContext["source"];
  patient: { id: string; fullName: string; ageYears: number | null };
  visits: (ClinicalContext["visits"][number] & { local: string })[];
  prescriptions: ClinicalContext["prescriptions"];
};

export function sanitizeClinicalContext(
  context: ClinicalContext,
): SanitizedClinicalContext {
  return {
    source: context.source,
    patient: {
      id: context.patient.id,
      fullName: context.patient.fullName,
      // Calendar-accurate, shared with the patient page (lib/age).
      ageYears: ageYears(context.patient.dateOfBirth),
    },
    visits: context.visits.map((v) => ({ ...v, local: localDateRo(v.date) })),
    prescriptions: context.prescriptions,
  };
}

// --- getSchedule -----------------------------------------------------------

export type ScheduleItem = {
  appointmentId: string;
  startsAt: string;
  local: string; // Bucharest wall-clock, pre-formatted — see localRo above
  endsAt: string;
  visitTypeName: string;
  patientName: string | null;
  status: string;
};

export async function getSchedule(
  ctx: PracticeContext,
  input: { fromIso?: string; days?: number },
): Promise<{ items: ScheduleItem[] }> {
  // Romania's days, not the server's (#98): Vercel's midnight is 02:00 or
  // 03:00 in Bucharest, and the early-morning "today" used to be yesterday.
  const day = (input.fromIso ? appDayOf(input.fromIso) : null) ?? appDayKey(new Date());
  const days = Math.min(Math.max(input.days ?? 1, 1), 14);
  const from = appDayStart(day);
  const to = appDayStart(addAppDays(day, days));

  const rows = await db1
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
      status: appointments.status,
      patientRef: appointments.patientRef,
      visitTypeName: visitTypes.name,
    })
    .from(appointments)
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId), // own schedule only
        gte(appointments.startsAt, from),
        lt(appointments.startsAt, to),
        inArray(appointments.status, ["booked", "confirmed", "completed"]),
      ),
    )
    .orderBy(appointments.startsAt);

  // Patient display names: one tier2 lookup for the page of refs.
  const refs = [...new Set(rows.map((r) => r.patientRef))];
  const names = refs.length
    ? await runWithAuditedPracticeContext(
        ctx,
        { action: "patient.read", resourceTable: "tier2.patients" },
        async (tx) =>
          (await tx.execute(sql`
            select id, full_name from tier2.patients
            where id in (${sql.join(refs.map((r) => sql`${r}`), sql`, `)})
          `)) as unknown as { id: string; full_name: string }[],
      )
    : [];
  const nameByRef = new Map(names.map((n) => [n.id, n.full_name]));

  return {
    items: rows.map((r) => ({
      appointmentId: r.id,
      startsAt: new Date(r.startsAt).toISOString(),
      local: localRo(r.startsAt),
      endsAt: new Date(r.endsAt).toISOString(),
      visitTypeName: r.visitTypeName,
      patientName: nameByRef.get(r.patientRef) ?? null,
      status: r.status,
    })),
  };
}

// --- patient resolution + summary/history ---------------------------------

// "My patient" — the ONE rule every assistant tool uses (lookups,
// navigation, proposals): a patient with a consultation under this physician,
// or with an appointment with them, upcoming or from the last 12 months,
// whatever its status. A first-visit patient on today's list is the doctor's
// patient before any consultation exists. A colleague's patient is neither.
// Clinical data stays bound to the doctor's own consultations
// (clinicalContext.ts); this rule only decides who the assistant can find.
const BOOKING_LOOKBACK_MS = 365 * DAY_MS;

/** Of `patientIds`, the ones booked with me (in the window), with my next appointment. */
async function bookedWithMe(
  ctx: PracticeContext,
  patientIds: string[],
): Promise<Map<string, Date | null>> {
  if (patientIds.length === 0) return new Map();
  const now = Date.now();
  const rows = await db1
    .select({ ref: appointments.patientRef, startsAt: appointments.startsAt, status: appointments.status })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId),
        inArray(appointments.patientRef, patientIds),
        gte(appointments.startsAt, new Date(now - BOOKING_LOOKBACK_MS)),
      ),
    );
  const next = new Map<string, Date | null>();
  for (const r of rows) {
    const at = new Date(r.startsAt);
    const upcoming = at.getTime() >= now && (r.status === "booked" || r.status === "confirmed");
    const prev = next.get(r.ref) ?? null;
    next.set(r.ref, upcoming && (!prev || at < prev) ? at : prev);
  }
  return next;
}

export type OwnPatientCandidate = {
  id: string;
  fullName: string;
  /** Null: booked with me, no consultation yet. */
  lastVisit: string | null;
  lastVisitLocal: string | null;
  nextAppointmentLocal: string | null;
};

/** The physician's OWN patients (the rule above) among those `filter` picks, newest visit first. */
async function ownPatientCandidates(
  ctx: PracticeContext,
  filter: SQL,
  audit: { patientId?: string } = {},
): Promise<OwnPatientCandidate[]> {
  // The practice's patients (RLS scopes them), each with my last
  // consultation if any; then which of them are booked with me.
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients", ...audit },
    async (tx) =>
      (await tx.execute(sql`
        select p.id, p.full_name, max(coalesce(v.started_at, v.created_at)) as last_visit
        from tier2.patients p
        left join tier2.visits v on v.patient_id = p.id and v.physician_id = ${ctx.memberId}
        where ${filter}
        group by p.id, p.full_name
        order by last_visit desc nulls last
        limit 200
      `)) as unknown as { id: string; full_name: string; last_visit: string | Date | null }[],
  );
  const booked = await bookedWithMe(
    ctx,
    rows.map((r) => r.id),
  );
  return rows
    .filter((r) => r.last_visit || booked.has(r.id))
    .slice(0, 5)
    .map((r) => {
      const next = booked.get(r.id) ?? null;
      return {
        id: r.id,
        fullName: r.full_name,
        lastVisit: r.last_visit ? new Date(r.last_visit).toISOString() : null,
        lastVisitLocal: r.last_visit ? localDateRo(r.last_visit) : null,
        nextAppointmentLocal: next ? localRo(next) : null,
      };
    });
}

// Resolve a spoken/typed name among the physician's OWN patients (the rule
// above): any order of the names, without diacritics, a small slip tolerated
// — the same name search as the patient list (identity.ts). Returns
// candidates with their id so the agent can disambiguate rather than guess.
export async function findOwnPatient(
  ctx: PracticeContext,
  name: string,
): Promise<{ candidates: OwnPatientCandidate[] }> {
  const filter = patientNameFilter(name, sql`p.full_name`);
  if (!filter) return { candidates: [] };
  return { candidates: await ownPatientCandidates(ctx, filter) };
}

/**
 * Who a tool means: a `patientId` (from earlier candidates — two namesakes
 * never get mixed up) or a name. The id wins when both are given.
 */
export type PatientRef = { patientId?: string; name?: string };

/** The candidates for a reference; one id gives at most one, and only if mine. */
export async function resolveOwnPatient(
  ctx: PracticeContext,
  ref: PatientRef,
): Promise<{ candidates: OwnPatientCandidate[] }> {
  const id = ref.patientId?.trim();
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { candidates: [] };
    return { candidates: await ownPatientCandidates(ctx, sql`p.id = ${id}`, { patientId: id }) };
  }
  return findOwnPatient(ctx, ref.name ?? "");
}

/** What the model sees of several namesakes: who they are, never contact data. */
export type AmbiguousCandidate = {
  id: string;
  fullName: string;
  lastVisitLocal: string | null;
  nextAppointmentLocal: string | null;
};

const ambiguous = (candidates: OwnPatientCandidate[]): { kind: "ambiguous"; candidates: AmbiguousCandidate[] } => ({
  kind: "ambiguous",
  candidates: candidates.map((c) => ({
    id: c.id,
    fullName: c.fullName,
    lastVisitLocal: c.lastVisitLocal,
    nextAppointmentLocal: c.nextAppointmentLocal,
  })),
});

/** One patient by id, if mine by the rule above (for navigation). */
export async function ownPatient(
  ctx: PracticeContext,
  patientId: string,
): Promise<{ fullName: string } | null> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients", patientId },
    async (tx) =>
      (await tx.execute(sql`
        select p.full_name,
          exists (select 1 from tier2.visits v where v.patient_id = p.id and v.physician_id = ${ctx.memberId}) as treated
        from tier2.patients p
        where p.id = ${patientId}
        limit 1
      `)) as unknown as { full_name: string; treated: boolean }[],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.treated || (await bookedWithMe(ctx, [patientId])).has(patientId)) return { fullName: row.full_name };
  return null;
}

/** Booked with me, no consultation yet: what the clinical tools answer instead of a summary. */
type NoVisits = { kind: "no_visits"; patientName: string; nextAppointmentLocal: string | null };
const noVisits = (c: OwnPatientCandidate): NoVisits => ({
  kind: "no_visits",
  patientName: c.fullName,
  nextAppointmentLocal: c.nextAppointmentLocal,
});

export async function getPatientSummary(
  ctx: PracticeContext,
  input: PatientRef,
): Promise<
  | { kind: "summary"; context: SanitizedClinicalContext }
  | { kind: "ambiguous"; candidates: AmbiguousCandidate[] }
  | NoVisits
  | { kind: "not_found" }
> {
  const { candidates } = await resolveOwnPatient(ctx, input);
  if (candidates.length === 0) return { kind: "not_found" };
  if (candidates.length > 1) {
    return ambiguous(candidates);
  }
  if (!candidates[0].lastVisit) return noVisits(candidates[0]);
  const context = await assistantClinicalContext(ctx, candidates[0].id, {
    visitLimit: 1,
  });
  return context
    ? { kind: "summary", context: sanitizeClinicalContext(context) }
    : { kind: "not_found" };
}

export async function getPatientHistory(
  ctx: PracticeContext,
  input: PatientRef & { limit?: number },
): Promise<Awaited<ReturnType<typeof getPatientSummary>>> {
  const { candidates } = await resolveOwnPatient(ctx, input);
  if (candidates.length === 0) return { kind: "not_found" };
  if (candidates.length > 1) {
    return ambiguous(candidates);
  }
  if (!candidates[0].lastVisit) return noVisits(candidates[0]);
  const context = await assistantClinicalContext(ctx, candidates[0].id, {
    visitLimit: Math.min(Math.max(input.limit ?? 5, 1), 20),
  });
  return context
    ? { kind: "summary", context: sanitizeClinicalContext(context) }
    : { kind: "not_found" };
}

// --- organisation ----------------------------------------------------------

// Cabinet identity + team + working hours. Non-PHI tier1 business data — the
// same information the reception agent reads for patients, so nothing here is
// more sensitive than what the practice already tells callers on the phone.
export async function getCabinetInfo(ctx: PracticeContext): Promise<unknown> {
  const [practice] = await db1
    .select({
      name: practices.name,
      specialty: practices.specialty,
      addressLine: practices.addressLine,
      city: practices.city,
      county: practices.county,
      contactPhone: practices.contactPhone,
      contactEmail: practices.contactEmail,
    })
    .from(practices)
    .where(eq(practices.id, ctx.practiceId))
    .limit(1);
  if (!practice) return { ok: false };

  const staff = await db1
    .select({
      id: members.id,
      name: members.displayName,
      role: members.role,
      specialty: members.specialty,
      weekday: memberAvailability.weekday,
      startTime: memberAvailability.startTime,
      endTime: memberAvailability.endTime,
    })
    .from(members)
    .leftJoin(memberAvailability, eq(memberAvailability.memberId, members.id))
    .where(eq(members.practiceId, ctx.practiceId));

  const WEEKDAYS_RO = ["luni", "marți", "miercuri", "joi", "vineri", "sâmbătă", "duminică"];
  const byMember = new Map<
    string,
    { name: string; role: string; specialty: string | null; hours: string[] }
  >();
  for (const row of staff) {
    const entry = byMember.get(row.id) ?? {
      name: row.name,
      role: row.role,
      specialty: row.specialty,
      hours: [],
    };
    if (row.weekday !== null && row.startTime && row.endTime) {
      entry.hours.push(
        `${WEEKDAYS_RO[row.weekday] ?? row.weekday} ${String(row.startTime).slice(0, 5)}–${String(row.endTime).slice(0, 5)}`,
      );
    }
    byMember.set(row.id, entry);
  }

  return {
    name: practice.name,
    specialty: practice.specialty,
    address:
      [practice.addressLine, practice.city, practice.county]
        .filter(Boolean)
        .join(", ") || null,
    phone: practice.contactPhone,
    email: practice.contactEmail,
    team: [...byMember.values()],
  };
}

// Services offered: name, duration, price. tier1, non-PHI.
export async function getVisitTypesInfo(ctx: PracticeContext): Promise<{
  items: { name: string; specialty: string; durationMin: number; price: string }[];
}> {
  const rows = await db1
    .select({
      name: visitTypes.name,
      specialty: visitTypes.specialty,
      durationMin: visitTypes.durationMin,
      priceCents: visitTypes.priceCents,
      currency: visitTypes.currency,
    })
    .from(visitTypes)
    .where(and(eq(visitTypes.practiceId, ctx.practiceId), eq(visitTypes.active, true)))
    .orderBy(visitTypes.name);
  return {
    items: rows.map((r) => ({
      name: r.name,
      specialty: r.specialty,
      durationMin: r.durationMin,
      price: `${(r.priceCents / 100).toFixed(0)} ${r.currency}`,
    })),
  };
}

// Free slots, via the same engine the calendar and reception use — so the
// assistant can never invent an opening the booking path would then refuse.
export async function getFreeSlots(
  ctx: PracticeContext,
  input: { visitTypeName?: string; fromIso?: string; days?: number; physicianName?: string },
): Promise<
  | { slots: { startsAt: string; physicianName: string }[]; visitTypeName: string }
  | { error: string }
> {
  const types = await db1
    .select({ id: visitTypes.id, name: visitTypes.name })
    .from(visitTypes)
    .where(and(eq(visitTypes.practiceId, ctx.practiceId), eq(visitTypes.active, true)));
  if (types.length === 0) return { error: "Cabinetul nu are tipuri de vizită active." };
  const wanted = input.visitTypeName?.trim().toLowerCase();
  const vt = wanted
    ? types.find((t) => t.name.toLowerCase().includes(wanted))
    : types[0];
  if (!vt) {
    return {
      error: `Nu am găsit tipul de vizită „${input.visitTypeName}". Tipuri disponibile: ${types.map((t) => t.name).join(", ")}.`,
    };
  }

  // Default to the asking physician's own slots; a named colleague widens it
  // to that colleague (org-level, non-PHI — the shared calendar shows the
  // same thing).
  let physicianId: string | undefined = ctx.memberId;
  if (input.physicianName) {
    const pattern = `%${input.physicianName.trim()}%`;
    const docs = await db1
      .select({ id: members.id, name: members.displayName })
      .from(members)
      .where(
        and(
          eq(members.practiceId, ctx.practiceId),
          eq(members.role, "physician"),
          sql`${members.displayName} ilike ${pattern}`,
        ),
      );
    if (docs.length === 0) return { error: "Nu am găsit medicul căutat." };
    if (docs.length > 1) {
      return {
        error: `Mai mulți medici se potrivesc: ${docs.map((d) => d.name).join(", ")}.`,
      };
    }
    physicianId = docs[0].id;
  }

  // The model's offset is a guess; its wall clock is Romania's (#98).
  const from = input.fromIso ? parseModelInstant(input.fromIso) : new Date();
  if (Number.isNaN(from.getTime())) return { error: "Data de început este invalidă." };
  const days = Math.min(Math.max(input.days ?? 7, 1), 14);
  const slots = await listSlots({
    practiceId: ctx.practiceId,
    visitTypeId: vt.id,
    from,
    to: new Date(from.getTime() + days * DAY_MS),
    physicianId,
  });
  return {
    visitTypeName: vt.name,
    // Cap what reaches the model: fifty slots answer "when am I free" just
    // as well as five hundred, at a fraction of the tokens.
    slots: slots.slice(0, 50).map((s) => ({
      startsAt: s.startsAt,
      local: localRo(s.startsAt),
      physicianName: s.physicianName,
    })),
  };
}

// --- per-patient depth ------------------------------------------------------

// Upcoming + recent appointments for ONE own patient. Names and times only —
// no contact data (identity-data rule above).
export async function getPatientAppointments(
  ctx: PracticeContext,
  input: PatientRef,
): Promise<
  | { kind: "ok"; patientName: string; upcoming: { startsAt: string; local: string; visitTypeName: string; status: string }[]; past: { startsAt: string; local: string; visitTypeName: string; status: string }[] }
  | { kind: "ambiguous"; candidates: AmbiguousCandidate[] }
  | { kind: "not_found" }
> {
  const { candidates } = await resolveOwnPatient(ctx, input);
  if (candidates.length === 0) return { kind: "not_found" };
  if (candidates.length > 1) {
    return ambiguous(candidates);
  }

  const rows = await db1
    .select({
      startsAt: appointments.startsAt,
      status: appointments.status,
      visitTypeName: visitTypes.name,
    })
    .from(appointments)
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId),
        eq(appointments.patientRef, candidates[0].id),
        inArray(appointments.status, ["booked", "confirmed", "completed", "no_show"]),
      ),
    )
    .orderBy(appointments.startsAt);

  const now = Date.now();
  const view = rows.map((r) => ({
    startsAt: new Date(r.startsAt).toISOString(),
    local: localRo(r.startsAt),
    visitTypeName: r.visitTypeName,
    status: r.status,
  }));
  return {
    kind: "ok",
    patientName: candidates[0].fullName,
    upcoming: view.filter((r) => new Date(r.startsAt).getTime() >= now),
    past: view.filter((r) => new Date(r.startsAt).getTime() < now).slice(-10),
  };
}

// Lab results for ONE own patient — the same physician-scoped, audited read
// the Analize tab uses. Clinical values only.
export async function getPatientLabs(
  ctx: PracticeContext,
  input: PatientRef,
): Promise<
  | { kind: "ok"; patientName: string; results: { testName: string; collectedAt: string; value: string; unit: string | null; referenceRange: string | null; status: string }[] }
  | { kind: "ambiguous"; candidates: AmbiguousCandidate[] }
  | { kind: "not_found" }
> {
  const { candidates } = await resolveOwnPatient(ctx, input);
  if (candidates.length === 0) return { kind: "not_found" };
  if (candidates.length > 1) {
    return ambiguous(candidates);
  }
  const results = await listPatientLabResultsForContext(ctx, {
    patientId: candidates[0].id,
  });
  return {
    kind: "ok",
    patientName: candidates[0].fullName,
    results: results.slice(0, 40).map((r) => ({
      testName: r.testName,
      collectedAt: r.collectedAt,
      value: r.valueText,
      unit: r.unit,
      referenceRange: r.referenceRange,
      status: r.status,
    })),
  };
}

// --- follow-ups + recall ---------------------------------------------------

export function getFollowupsDue(): { message: string } {
  return { message: FOLLOWUP_IN_PORTAL_RO };
}

export async function getRecallList(
  ctx: PracticeContext,
  input: { months?: number },
): Promise<{ items: { patientName: string; lastVisit: string; local: string; monthsAgo: number }[] }> {
  const months = Math.min(Math.max(input.months ?? 6, 1), 36);
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select p.full_name, max(coalesce(v.started_at, v.created_at)) as last_visit
        from tier2.patients p
        join tier2.visits v on v.patient_id = p.id
        where v.physician_id = ${ctx.memberId}
        group by p.id, p.full_name
        having max(coalesce(v.started_at, v.created_at)) < now() - (${months} || ' months')::interval
        order by last_visit asc
        limit 50
      `)) as unknown as { full_name: string; last_visit: string | Date }[],
  );
  const now = Date.now();
  return {
    items: rows.map((r) => {
      const last = new Date(r.last_visit);
      return {
        patientName: r.full_name,
        lastVisit: last.toISOString(),
        local: localDateRo(last),
        monthsAgo: Math.floor((now - last.getTime()) / (30 * DAY_MS)),
      };
    }),
  };
}

// --- billing / reviews / activity ------------------------------------------

export async function getBillingStatus(
  ctx: PracticeContext,
): Promise<{
  outstandingCents: number;
  outstandingCount: number;
  draftCount: number;
  currency: string;
}> {
  // Own-appointment subset, same scope as the invoicing UI (TASK-067).
  const rows = await listInvoices(ctx.practiceId, {
    isAdmin: false,
    physicianId: ctx.memberId,
  });
  const outstanding = rows.filter((r) => r.status === "issued");
  return {
    outstandingCents: outstanding.reduce((sum, r) => sum + r.totalCents, 0),
    outstandingCount: outstanding.length,
    draftCount: rows.filter((r) => r.status === "draft").length,
    currency: rows[0]?.currency ?? "RON",
  };
}

export async function getPendingReviews(
  ctx: PracticeContext,
): Promise<{ items: { visitId: string; patientName: string; formName: string; draftReadyAt: string }[] }> {
  const { items } = await getReviewQueueForContext(ctx); // already physician-scoped
  return { items };
}

export async function getMyActivityStats(
  ctx: PracticeContext,
): Promise<{ confirmedThisMonth: number; pendingReviews: number; prescriptionsThisMonth: number }> {
  const stats = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits" },
    async (tx) => {
      const [row] = (await tx.execute(sql`
        select
          (select count(*) from tier2.visits
            where physician_id = ${ctx.memberId} and status = 'confirmed'
              and coalesce(started_at, created_at) >= date_trunc('month', now()))::int as confirmed,
          (select count(*) from tier2.visits
            where physician_id = ${ctx.memberId} and status = 'draft_ready')::int as pending,
          (select count(*) from tier2.prescriptions
            where physician_id = ${ctx.memberId}
              and created_at >= date_trunc('month', now()))::int as rx
      `)) as unknown as { confirmed: number; pending: number; rx: number }[];
      return row;
    },
  );
  return {
    confirmedThisMonth: stats.confirmed,
    pendingReviews: stats.pending,
    prescriptionsThisMonth: stats.rx,
  };
}

// --- dispatch --------------------------------------------------------------

// The agent's tool loop calls this; unknown tools are a hard error (the tool
// list and this map must stay in lockstep).
export async function executeReadTool(
  ctx: PracticeContext,
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "getSchedule":
      return getSchedule(ctx, input as { fromIso?: string; days?: number });
    case "getCabinetInfo":
      return getCabinetInfo(ctx);
    case "getVisitTypes":
      return getVisitTypesInfo(ctx);
    case "getFreeSlots":
      return getFreeSlots(
        ctx,
        input as { visitTypeName?: string; fromIso?: string; days?: number; physicianName?: string },
      );
    case "getPatientAppointments":
      return getPatientAppointments(ctx, input as PatientRef);
    case "getPatientLabs":
      return getPatientLabs(ctx, input as PatientRef);
    case "getPatientSummary":
      return getPatientSummary(ctx, input as PatientRef);
    case "getPatientHistory":
      return getPatientHistory(ctx, input as PatientRef & { limit?: number });
    case "getFollowupsDue":
      return getFollowupsDue();
    case "getRecallList":
      return getRecallList(ctx, input as { months?: number });
    case "getBillingStatus":
      return getBillingStatus(ctx);
    case "getPendingReviews":
      return getPendingReviews(ctx);
    case "getMyActivityStats":
      return getMyActivityStats(ctx);
    default:
      throw new Error(`unknown read tool: ${name}`);
  }
}
