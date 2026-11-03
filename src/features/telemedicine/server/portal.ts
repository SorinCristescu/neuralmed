import "server-only";

import { roomEndsAt } from "@/features/telemedicine/call-window";

import { and, eq, inArray, sql } from "drizzle-orm";

import { cnpFacts, isValidCnp } from "@/lib/cnp";
import { TELECONSULT_INFO_VERSION } from "@/features/telemedicine/info-text";
import {
  runWithAuditedPatientContext,
  runWithPatientContext,
  type PatientPortalContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, specialty, teleconsultOutcomes, teleconsultSessions } from "@/lib/db/tier1/schema";
import type { Outcome } from "@/features/telemedicine/outcome";
import { myReportState, type MyReport } from "@/features/telemedicine/server/reports";
import { parseTelemedicineTexts } from "@/features/telemedicine/setup";

// The patient's side of a Teleconsultație booking (#252): the identity it
// needs (the CNP, and so the birth date), the «first consultation in the
// cabinet» rule, and the acceptance of the HG 1133 information with the
// separate scribe decision (tier2.teleconsult_acceptances, 0144).

/** The account's Pacienți (by id) who still lack a CNP or a birth date. */
export async function identityGaps(ctx: PatientPortalContext, patientIds: string[]): Promise<Set<string>> {
  if (patientIds.length === 0) return new Set();
  const rows = (await runWithPatientContext(ctx, (tx) =>
    tx.execute(sql`
      select id from tier2.patients
      where id in ${patientIds}
        and (cnp is null or date_of_birth is null)
    `),
  )) as unknown as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

/** «patientId:practiceId» for every Pacient who already had a visit in that cabinet (in_person_first). */
export async function priorVisits(patientIds: string[], practiceIds: string[]): Promise<Set<string>> {
  if (patientIds.length === 0 || practiceIds.length === 0) return new Set();
  const rows = await db1
    .selectDistinct({ patientId: appointments.patientRef, practiceId: appointments.practiceId })
    .from(appointments)
    .where(
      and(
        inArray(appointments.patientRef, patientIds),
        inArray(appointments.practiceId, practiceIds),
        eq(appointments.status, "completed"),
        eq(appointments.modality, "office"),
      ),
    );
  return new Set(rows.map((r) => `${r.patientId}:${r.practiceId}`));
}

export type IdentityResult = { ok: true } | { ok: false; message: string };

/** Fills the blanks of the Pacient's record with the CNP and the birth date it gives; never overwrites. */
export async function fillIdentity(
  ctx: PatientPortalContext,
  input: { patientId: string; cnp: string },
): Promise<IdentityResult> {
  const cnp = input.cnp.replace(/\s/g, "");
  if (!isValidCnp(cnp)) return { ok: false, message: "CNP-ul nu este valid. Verificați cele 13 cifre." };
  const facts = cnpFacts(cnp);
  if (!facts) return { ok: false, message: "CNP-ul nu este valid. Verificați cele 13 cifre." };
  try {
    const done = await runWithAuditedPatientContext(
      ctx,
      { action: "patient_identity.write", resourceTable: "tier2.patients" },
      async (tx, patient) =>
        ((await tx.execute(
          sql`select tier2.portal_fill_identity(${patient.id}, ${cnp}, ${facts.dateOfBirth}::date) as ok`,
        )) as unknown as { ok: boolean }[])[0]?.ok === true,
      undefined,
      { patientId: input.patientId },
    );
    return done ? { ok: true } : { ok: false, message: "Persoana nu a fost găsită." };
  } catch {
    // The cabinet already has another record with this CNP (0105).
    return { ok: false, message: "Cabinetul are deja acest CNP la altă fișă. Vă rugăm să sunați la cabinet." };
  }
}

export type AcceptanceResult = { ok: true } | { ok: false; message: string };

/**
 * The patient accepts the information for one Teleconsultație and decides on
 * the scribe. Only for a video Programare of this Pacient that has not
 * started; a second acceptance of the same one keeps the first.
 */
export async function recordAcceptance(
  ctx: PatientPortalContext,
  input: { appointmentId: string; patientId: string; infoVersion: string; scribeConsent: boolean },
  now: Date = new Date(),
): Promise<AcceptanceResult> {
  if (input.infoVersion !== TELECONSULT_INFO_VERSION) {
    return { ok: false, message: "Textul informațiilor s-a schimbat. Reîncărcați pagina și citiți-l din nou." };
  }
  const [appt] = await db1
    .select({ practiceId: appointments.practiceId, patientRef: appointments.patientRef, modality: appointments.modality, status: appointments.status, endsAt: appointments.endsAt })
    .from(appointments)
    .where(eq(appointments.id, input.appointmentId));
  if (!appt || appt.patientRef !== input.patientId || appt.modality !== "video") {
    return { ok: false, message: "Teleconsultația nu a fost găsită." };
  }
  if (appt.status === "cancelled" || appt.endsAt.getTime() < now.getTime()) {
    return { ok: false, message: "Teleconsultația s-a încheiat sau a fost anulată." };
  }
  const written = await runWithAuditedPatientContext(
    ctx,
    { action: "teleconsult_acceptance.write", resourceTable: "tier2.teleconsult_acceptances", resourceId: input.appointmentId },
    async (tx, patient) => {
      await tx.execute(sql`
        insert into tier2.teleconsult_acceptances
          (appointment_id, practice_id, patient_id, info_version, accepted_by_clerk_user_id, scribe_consent)
        values (${input.appointmentId}, ${appt.practiceId}, ${patient.id}, ${input.infoVersion},
                ${ctx.clerkUserId}, ${input.scribeConsent})
        on conflict (appointment_id) do nothing
      `);
      return true;
    },
    undefined,
    { patientId: input.patientId },
  ).catch(() => null);
  return written ? { ok: true } : { ok: false, message: "Acordul nu s-a putut salva. Reîncercați." };
}

/**
 * The patient changes the scribe decision (Q-B3): until the doctor lets them
 * into the call; after that the scribe may already be listening.
 */
export async function setScribeConsent(
  ctx: PatientPortalContext,
  input: { appointmentId: string; patientId: string; scribeConsent: boolean },
): Promise<AcceptanceResult> {
  const [appt] = await db1
    .select({ patientRef: appointments.patientRef, modality: appointments.modality, status: appointments.status })
    .from(appointments)
    .where(eq(appointments.id, input.appointmentId));
  if (!appt || appt.patientRef !== input.patientId || appt.modality !== "video") {
    return { ok: false, message: "Teleconsultația nu a fost găsită." };
  }
  const [session] = await db1
    .select({ admittedAt: teleconsultSessions.admittedAt, endedAt: teleconsultSessions.endedAt })
    .from(teleconsultSessions)
    .where(eq(teleconsultSessions.appointmentId, input.appointmentId));
  if (session?.admittedAt || session?.endedAt || (appt.status !== "booked" && appt.status !== "confirmed")) {
    return { ok: false, message: "Acordul se poate schimba doar până intrați în apel." };
  }
  const written = await runWithAuditedPatientContext(
    ctx,
    { action: "teleconsult_acceptance.write", resourceTable: "tier2.teleconsult_acceptances", resourceId: input.appointmentId },
    async (tx, patient) => {
      const rows = (await tx.execute(sql`
        update tier2.teleconsult_acceptances set scribe_consent = ${input.scribeConsent}, scribe_decided_at = now()
         where appointment_id = ${input.appointmentId} and patient_id = ${patient.id}
         returning appointment_id
      `)) as unknown as { appointment_id: string }[];
      return rows.length > 0;
    },
    undefined,
    { patientId: input.patientId },
  ).catch(() => null);
  return written ? { ok: true } : { ok: false, message: "Acordul nu s-a putut salva. Reîncercați." };
}

export type Acceptance = { acceptedAt: string; infoVersion: string; scribeConsent: boolean };

/** The acceptance of one Teleconsultație, as the portal account sees it; null when there is none. */
export async function getAcceptance(
  ctx: PatientPortalContext,
  input: { appointmentId: string; patientId: string },
): Promise<Acceptance | null> {
  const rows = (await runWithPatientContext(ctx, (tx) =>
    tx.execute(sql`
      select accepted_at, info_version, scribe_consent
      from tier2.teleconsult_acceptances
      where appointment_id = ${input.appointmentId} and patient_id = ${input.patientId}
    `),
  )) as unknown as { accepted_at: Date | string; info_version: string; scribe_consent: boolean }[];
  const r = rows[0];
  return r
    ? { acceptedAt: new Date(r.accepted_at).toISOString(), infoVersion: r.info_version, scribeConsent: r.scribe_consent }
    : null;
}

export type TeleconsultBlock = {
  appointmentId: string;
  patientId: string;
  cabinetName: string;
  contact: string;
  support: string;
  doctor: { name: string; qualification: string };
  fee: string;
  acceptance: Acceptance | null;
  /** The call has not ended and the Programare is live: the acceptance may still be given. */
  open: boolean;
  /** How it ended (#256), once it did. */
  outcome: Outcome | null;
  /** «Nu s-a ținut» (#256): whether it may be reported now, and the report if it was. */
  canReport: boolean;
  report: MyReport | null;
};

const lei = (cents: number) => `${(cents / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 })} lei`;

/** What the portal's Programare page shows for a Teleconsultație (#252); null for a visit in the cabinet. */
export async function teleconsultBlock(
  ctx: PatientPortalContext,
  appt: {
    id: string;
    patientRef: string;
    modality: string;
    status: string;
    endsAt: Date;
    practiceName: string;
    physicianName: string;
    physicianSpecialty: string | null;
    priceCents: number;
    settings: unknown;
    contactPhone: string | null;
  },
  now: Date = new Date(),
): Promise<TeleconsultBlock | null> {
  if (appt.modality !== "video") return null;
  const [name] = appt.physicianSpecialty
    ? await db1.select({ nameRo: specialty.nameRo }).from(specialty).where(eq(specialty.code, appt.physicianSpecialty))
    : [];
  const texts = parseTelemedicineTexts(appt.settings);
  const [ended] = await db1
    .select({ outcome: teleconsultOutcomes.outcome })
    .from(teleconsultOutcomes)
    .where(eq(teleconsultOutcomes.appointmentId, appt.id));
  const outcome = (ended?.outcome as Outcome | undefined) ?? null;
  return {
    appointmentId: appt.id,
    patientId: appt.patientRef,
    cabinetName: appt.practiceName,
    contact: texts.contact || appt.contactPhone || appt.practiceName,
    support: texts.support || "Echipa NeuralMed: office@neuralmed.io",
    doctor: { name: appt.physicianName, qualification: name ? `medic, ${name.nameRo}` : "medic" },
    fee: lei(appt.priceCents),
    acceptance: await getAcceptance(ctx, { appointmentId: appt.id, patientId: appt.patientRef }),
    // Open while the call can still be entered: 30 minutes past the end (#95).
    open: !outcome && (appt.status === "booked" || appt.status === "confirmed") && now.getTime() < roomEndsAt(appt).getTime(),
    outcome,
    ...((outcome && (await myReportState(ctx, appt.id, now))) || { canReport: false, report: null }),
  };
}
