import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import {
  appointmentStatusFor,
  buildJournal,
  canMarkPatientAbsent,
  journalLines,
  type DoctorOutcome,
  type Journal,
  type JournalIncident,
  type JournalOutcome,
} from "@/features/telemedicine/outcome";
import { ownSession } from "@/features/telemedicine/server/call";
import { resetTeleconsultSession } from "@/features/telemedicine/server/session-reset";
import { sendTeleconsultNotHeld } from "@/features/telemedicine/server/outcome-email";
import type { PatientEmailSender } from "@/features/notifications/server/patient-email";
import type { PracticeContext } from "@/lib/auth/context";
import { appDayKey } from "@/lib/datetime";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, teleconsultOutcomes, teleconsultSessions } from "@/lib/db/tier1/schema";
import { deleteMeeting } from "@/lib/video/whereby";

// The doctor closes a Teleconsultație (#256, T7): the outcome (tier1, once),
// the journal of HG 1133 art. 10 in the Fișa (tier2), the appointment's
// status, the room gone. «Mută» writes the journal of the hour that did not
// happen and forgets the call, so the new hour gets a new room.

export type CloseResult = { ok: true } | Refusal;
type Refusal = { ok: false; message: string };
const NOT_YOURS: Refusal = { ok: false, message: "Teleconsultația nu a fost găsită." };
const CLOSED: Refusal = { ok: false, message: "Teleconsultația e deja închisă." };

type Appt = { id: string; practiceId: string; patientRef: string; physicianId: string; startsAt: Date };
type Session = NonNullable<Awaited<ReturnType<typeof ownSession>>>;

async function loadAppt(ctx: PracticeContext, appointmentId: string): Promise<Appt | null> {
  const [a] = await db1
    .select({
      id: appointments.id,
      practiceId: appointments.practiceId,
      patientRef: appointments.patientRef,
      physicianId: appointments.physicianId,
      startsAt: appointments.startsAt,
    })
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.practiceId, ctx.practiceId)));
  return a ?? null;
}

/** What the journal says now: the patient, the visit of the call, the documents issued in it. */
async function composeJournal(
  ctx: PracticeContext,
  appt: Appt,
  session: Session,
  reason: string | null,
  now: Date,
): Promise<{ journal: Journal; visitId: string | null }> {
  const [doctor] = await db1.select({ name: members.displayName }).from(members).where(eq(members.id, appt.physicianId));
  const since = session.doctorJoinedAt ?? appt.startsAt;
  const tier2 = await runWithAuditedPracticeContext(
    ctx,
    { action: "teleconsult_journal.read", resourceTable: "tier2.visits" },
    async (tx) => {
      const [patient] = (await tx.execute(sql`
        select full_name from tier2.patients where id = ${appt.patientRef}
      `)) as unknown as { full_name: string }[];
      const [visit] = (await tx.execute(sql`
        select id from tier2.visits
         where appointment_id = ${appt.id} and status <> 'aborted'
         order by created_at desc limit 1
      `)) as unknown as { id: string }[];
      const documents = (await tx.execute(sql`
        select id, file_name as title from tier2.lab_documents
         where patient_id = ${appt.patientRef}
           and practice_id = ${ctx.practiceId}
           and kind = 'issued_document'
           and (visit_id = ${visit?.id ?? null} or created_at >= ${since.toISOString()}::timestamptz)
         order by created_at
      `)) as unknown as { id: string; title: string }[];
      return { patientName: patient?.full_name ?? "Pacient", visitId: visit?.id ?? null, documents };
    },
  );
  const journal = buildJournal({
    provider: session.provider,
    admittedAt: session.admittedAt,
    doctorJoinedAt: session.doctorJoinedAt,
    endedAt: now,
    physicianName: doctor?.name ?? "Medic",
    patientName: tier2.patientName,
    identityVerifiedAt: session.identityVerifiedAt,
    documents: tier2.documents,
    incidents: (session.incidents as JournalIncident[]) ?? [],
    reason,
  });
  return { journal, visitId: tier2.visitId };
}

async function writeJournal(
  ctx: PracticeContext,
  appt: Appt,
  outcome: JournalOutcome,
  composed: { journal: Journal; visitId: string | null },
): Promise<void> {
  await runWithAuditedPracticeContext(
    ctx,
    { action: "teleconsult_journal.write", resourceTable: "tier2.teleconsult_journals" },
    async (tx) => {
      await tx.execute(sql`
        insert into tier2.teleconsult_journals (practice_id, patient_id, physician_id, appointment_id, visit_id, outcome, journal)
        values (${ctx.practiceId}, ${appt.patientRef}, ${ctx.memberId}, ${appt.id}, ${composed.visitId}, ${outcome},
                ${JSON.stringify(composed.journal)}::jsonb)
      `);
      // The consultation recorded in the call happened by video (0062's setting).
      if (composed.visitId) {
        await tx.execute(sql`update tier2.visits set setting = 'telemedicine' where id = ${composed.visitId}`);
      }
    },
  );
}

/** The journal as it would be written now, for the close screen. */
export async function journalPreview(
  ctx: PracticeContext,
  appointmentId: string,
  now: Date = new Date(),
): Promise<{ ok: true; lines: { label: string; value: string }[]; canMarkPatientAbsent: boolean } | { ok: false; message: string }> {
  const session = await ownSession(ctx, appointmentId);
  const appt = session ? await loadAppt(ctx, appointmentId) : null;
  if (!session || !appt) return NOT_YOURS;
  const { journal } = await composeJournal(ctx, appt, session, null, now);
  return { ok: true, lines: journalLines(journal), canMarkPatientAbsent: canMarkPatientAbsent({ startsAt: appt.startsAt, admittedAt: session.admittedAt }, now) };
}

export async function closeTeleconsult(
  ctx: PracticeContext,
  appointmentId: string,
  input: { outcome: DoctorOutcome; reason?: string | null },
  now: Date = new Date(),
  deps: { email?: PatientEmailSender } = {},
): Promise<CloseResult> {
  const session = await ownSession(ctx, appointmentId);
  const appt = session ? await loadAppt(ctx, appointmentId) : null;
  if (!session || !appt) return NOT_YOURS;
  if (session.endedAt) return CLOSED;
  if (input.outcome === "patient_absent" && !canMarkPatientAbsent({ startsAt: appt.startsAt, admittedAt: session.admittedAt }, now)) {
    return { ok: false, message: "«Pacientul nu a venit» se poate marca la 10 minute după ora programării, dacă nu l-ați primit." };
  }
  // The outcome first: it is the lock (one per appointment).
  const [claimed] = await db1
    .insert(teleconsultOutcomes)
    .values({ appointmentId, practiceId: ctx.practiceId, outcome: input.outcome, decidedBy: ctx.memberId, decidedAt: now })
    .onConflictDoNothing()
    .returning({ id: teleconsultOutcomes.appointmentId });
  if (!claimed) return CLOSED;
  try {
    const composed = await composeJournal(ctx, appt, session, input.reason ?? null, now);
    await writeJournal(ctx, appt, input.outcome, composed);
  } catch (err) {
    // Without its journal the close did not happen: let the doctor try again.
    await db1.delete(teleconsultOutcomes).where(eq(teleconsultOutcomes.appointmentId, appointmentId));
    console.error("[teleconsult] journal failed:", err instanceof Error ? err.message : err);
    return { ok: false, message: "Jurnalul nu s-a putut scrie. Reîncercați." };
  }
  await db1
    .update(teleconsultSessions)
    .set({ endedAt: sql`coalesce(${teleconsultSessions.endedAt}, now())` })
    .where(eq(teleconsultSessions.appointmentId, appointmentId));
  await db1
    .update(appointments)
    .set({ status: appointmentStatusFor(input.outcome), updatedAt: now })
    .where(and(eq(appointments.id, appointmentId), inArray(appointments.status, ["booked", "confirmed", "no_show"])));
  if (session.meetingId) await deleteMeeting(session.meetingId).catch(() => undefined);
  // Not held: the patient hears it by e-mail (the design's «stări roșii»).
  if (input.outcome === "technical" || input.outcome === "patient_absent") {
    await sendTeleconsultNotHeld({ practiceId: ctx.practiceId, appointmentId, outcome: input.outcome }, deps.email);
  }
  return { ok: true };
}

/** «Mută teleconsultația»: the journal of this hour, then the call is forgotten; the calendar moves it. */
export async function moveTeleconsult(
  ctx: PracticeContext,
  appointmentId: string,
  now: Date = new Date(),
): Promise<{ ok: true; href: string } | { ok: false; message: string }> {
  const session = await ownSession(ctx, appointmentId);
  const appt = session ? await loadAppt(ctx, appointmentId) : null;
  if (!session || !appt) return NOT_YOURS;
  if (session.endedAt) return CLOSED;
  await writeJournal(ctx, appt, "moved", await composeJournal(ctx, appt, session, null, now));
  await resetTeleconsultSession(appointmentId);
  return { ok: true, href: `/appointments?date=${appDayKey(appt.startsAt)}&appointment=${appointmentId}` };
}

export type JournalEntry = { id: string; outcome: JournalOutcome; createdAt: string; journal: Journal };

/** The Teleconsultații journals of a patient, for the Fișa (clinical staff; RLS 0147). */
export async function listTeleconsultJournals(ctx: PracticeContext, patientId: string): Promise<JournalEntry[]> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "teleconsult_journal.read", resourceTable: "tier2.teleconsult_journals" },
    async (tx) =>
      (await tx.execute(sql`
        select id, outcome, created_at, journal from tier2.teleconsult_journals
         where patient_id = ${patientId}
         order by created_at desc limit 100
      `)) as unknown as { id: string; outcome: JournalOutcome; created_at: string | Date; journal: Journal }[],
  );
  return rows.map((r) => ({ id: r.id, outcome: r.outcome, createdAt: new Date(r.created_at).toISOString(), journal: r.journal }));
}
