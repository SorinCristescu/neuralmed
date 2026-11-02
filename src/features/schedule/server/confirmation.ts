import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { messageSubject } from "@/features/patients/messageSubject";
import { patientAccountsEnabled } from "@/features/portal/patient-accounts";
import { isReceptionTestSettings } from "@/features/reception-lab/testCabinet";
import { appointmentConfirmationEmail } from "@/features/schedule/confirmation-email";
import { appointmentPagePath, mintAppointmentKey } from "@/features/schedule/server/action-key";
import { teleconsultConfirmationEmail } from "@/features/telemedicine/emails";
import { parseTelemedicineTexts } from "@/features/telemedicine/setup";
import type { AppointmentChannel } from "@/features/schedule/server/appointments";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, specialty, visitTypes } from "@/lib/db/tier1/schema";

// The confirmation e-mail of a new Programare (ticket #69, spec #65). The
// booking funnel (bookAppointmentForContext) calls this once, right after the
// appointment row is written, so every Canal that books gets it by
// construction and nothing else sends it: one confirmation per Programare.
//
// Nothing leaves for:
//   - Venit direct (Canal «direct»): the patient is at the desk;
//   - the reception test cabinet: its bookings are lab runs (testCabinet.ts);
//   - a Pacient with no e-mail on the Fișa.
// The demo is not stopped here (ticket #115): the one patient sender skips a
// demo Pacient's invented address and marks a real one «[Demo]».
// The recipient is the e-mail on the Fișa; for a minor that is the address
// the Aparținător gave (the Aparținător's own e-mail comes in stage 2).
//
// The e-mail links to the Programare's page (ticket #71), on a key minted for
// this e-mail; without a key (or without APP_URL) it still goes, without the
// link, pointing at the Cabinet's phone as before.
//
// The send goes through the one patient sender, which logs every attempt in
// the jurnalul emailurilor. Never throws: a failed confirmation must not undo
// a booking. Returns true only when Resend accepted the message.

/** A Programare and its recipient, as every e-mail about it needs them. */
export type AppointmentEmailContext = {
  practiceId: string;
  startsAt: Date;
  physicianName: string;
  visitTypeName: string;
  practiceName: string;
  address: string | null;
  practicePhone: string | null;
  /** The e-mail on the Fișa (for a minor, the address the Aparținător gave). */
  to: string;
  /** Who the e-mail greets: the patient, or a minor's Aparținător. */
  patientName: string | null;
  /** A minor: the child's first name. */
  forChild: string | null;
  /** A Teleconsultație (#252): what its e-mails add; null for a visit in the cabinet. */
  teleconsult: {
    fee: string;
    physicianQualification: string;
    contact: string;
    support: string;
  } | null;
};

const lei = (cents: number) => `${(cents / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 })} lei`;

/**
 * Loads a Programare for an e-mail to its Pacient, or null when none may
 * leave: the reception test cabinet, or no e-mail on the Fișa. The Canal
 * («direct») is the caller's to check, before any read.
 * Shared by the confirmation (#69), the move and cancellation e-mails (#70)
 * and the memento (#73).
 */
export async function loadAppointmentEmailContext(input: {
  practiceId: string;
  appointmentId: string;
}): Promise<AppointmentEmailContext | null> {
  const [row] = await db1
    .select({
      startsAt: appointments.startsAt,
      patientRef: appointments.patientRef,
      physicianName: members.displayName,
      visitTypeName: visitTypes.name,
      practiceName: practices.name,
      settings: practices.settings,
      addressLine: practices.addressLine,
      city: practices.city,
      county: practices.county,
      contactPhone: practices.contactPhone,
      modality: appointments.modality,
      priceCents: visitTypes.priceCents,
      specialtyName: specialty.nameRo,
    })
    .from(appointments)
    .innerJoin(practices, eq(practices.id, appointments.practiceId))
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .leftJoin(specialty, eq(specialty.code, members.specialty))
    .where(and(eq(appointments.id, input.appointmentId), eq(appointments.practiceId, input.practiceId)))
    .limit(1);
  if (!row || isReceptionTestSettings(row.settings)) return null;

  const [patient] = (await runWithAuditedSystemContext(
    input.practiceId,
    { action: "patient.read", resourceTable: "tier2.patients", patientId: row.patientRef },
    (tx) =>
      tx.execute(sql`
        select message_email as email, first_name, full_name, date_of_birth::text as date_of_birth, legal_guardian
        from tier2.patients where id = ${row.patientRef}
      `),
  )) as unknown as {
    email: string | null;
    first_name: string | null;
    full_name: string;
    date_of_birth: string | null;
    legal_guardian: { name: string | null } | null;
  }[];
  // The Aparținător's own email when the Fișă has one (0121), else the Pacient's.
  const to = patient?.email?.trim();
  if (!to) return null;

  // A minor (spec #1, D10): the e-mail greets the Aparținător and names the child.
  const subject = messageSubject({
    firstName: patient.first_name,
    fullName: patient.full_name,
    dateOfBirth: patient.date_of_birth,
    guardian: patient.legal_guardian,
  });
  return {
    practiceId: input.practiceId,
    startsAt: row.startsAt,
    physicianName: row.physicianName,
    visitTypeName: row.visitTypeName,
    practiceName: row.practiceName,
    address: [row.addressLine, row.city, row.county].filter(Boolean).join(", ") || null,
    practicePhone: row.contactPhone,
    to,
    patientName: subject ? subject.guardianName : patient.full_name,
    forChild: subject?.child ?? null,
    teleconsult:
      row.modality === "video"
        ? (() => {
            const texts = parseTelemedicineTexts(row.settings);
            return {
              fee: lei(row.priceCents),
              physicianQualification: row.specialtyName ? `medic, ${row.specialtyName}` : "medic",
              contact: texts.contact || row.contactPhone || row.practiceName,
              support: texts.support || "Echipa NeuralMed: office@neuralmed.io",
            };
          })()
        : null,
  };
}

export async function sendAppointmentConfirmation(
  input: { practiceId: string; appointmentId: string; channel: AppointmentChannel },
  email: PatientEmailSender = sendPatientEmail,
): Promise<boolean> {
  if (input.channel === "direct") return false;
  try {
    const a = await loadAppointmentEmailContext(input);
    if (!a) return false;
    if (a.teleconsult) return await sendTeleconsultConfirmation(input, a, a.teleconsult, email);
    const pageUrl = await appointmentPageUrl(input.practiceId, input.appointmentId);
    const message = appointmentConfirmationEmail({
      practiceName: a.practiceName,
      patientName: a.patientName,
      forChild: a.forChild,
      startsAt: a.startsAt,
      physicianName: a.physicianName,
      visitTypeName: a.visitTypeName,
      address: a.address,
      practicePhone: a.practicePhone,
      pageUrl,
      assetBase: process.env.APP_URL,
    });
    return await email({
      kind: "appointment_confirmation",
      practiceId: input.practiceId,
      to: a.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  } catch (err) {
    console.error(
      `[schedule] confirmation e-mail failed for appointment ${input.appointmentId}:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}

/**
 * A Teleconsultație's confirmation (#252): the HG 1133 information in the
 * e-mail, and the way into the portal. Booked from the portal, the patient
 * has just accepted the information; booked by the cabinet, they still must.
 */
async function sendTeleconsultConfirmation(
  input: { practiceId: string; appointmentId: string; channel: AppointmentChannel },
  a: AppointmentEmailContext,
  t: NonNullable<AppointmentEmailContext["teleconsult"]>,
  email: PatientEmailSender,
): Promise<boolean> {
  const base = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");
  const message = teleconsultConfirmationEmail({
    practiceName: a.practiceName,
    patientName: a.patientName,
    forChild: a.forChild,
    startsAt: a.startsAt,
    physicianName: a.physicianName,
    physicianQualification: t.physicianQualification,
    visitTypeName: a.visitTypeName,
    fee: t.fee,
    contact: t.contact,
    support: t.support,
    practicePhone: a.practicePhone,
    portalUrl: `${base}/portal/programari/${input.appointmentId}`,
    needsConsent: input.channel !== "portal",
    assetBase: process.env.APP_URL,
  });
  return email({
    kind: "appointment_confirmation",
    practiceId: input.practiceId,
    to: a.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
}

/**
 * Where the e-mail's buttons lead, or null: the e-mail never waits on it.
 * With patient accounts on, the Programare in the portal (#86); otherwise a
 * fresh key's page (/programare/<key>, #71).
 */
export async function appointmentPageUrl(practiceId: string, appointmentId: string): Promise<string | null> {
  const base = (process.env.APP_URL ?? "").trim().replace(/\/$/, "");
  if (!base) return null;
  if (patientAccountsEnabled()) return `${base}/portal/programari/${appointmentId}`;
  try {
    const key = await mintAppointmentKey({ practiceId, appointmentId });
    return key ? `${base}${appointmentPagePath(key)}` : null;
  } catch (err) {
    console.error(
      `[schedule] no page link for appointment ${appointmentId}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
