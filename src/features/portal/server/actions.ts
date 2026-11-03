import "server-only";

import { createHash } from "node:crypto";

import { currentUser } from "@clerk/nextjs/server";

import { isDemo } from "@/lib/demo/mode";
import { demoPatientPortalContext } from "@/lib/demo/patient";
import { sql } from "drizzle-orm";

import { portalLinkState, type PortalLinkState } from "@/features/patients/server/account-link";
import {
  getPortalAppointment,
  ownPortalAppointment,
  listPortalAppointments,
  portalFreeSlots,
  type PortalAppointment,
  type PortalAppointmentDetail,
} from "@/features/portal/server/appointments";
import type { FreeSlotsResult } from "@/features/schedule/server/action-link";
import { listLinkQuestions, type LinkQuestion } from "@/features/portal/server/link-answers";
import { listPortalFamily, type PortalPerson } from "@/features/portal/server/practices";
import { teleconsultBlock, type TeleconsultBlock } from "@/features/telemedicine/server/portal";
import { getPortalFollowup, portalFollowupsDue, type PortalFollowup } from "@/features/followup/server/portal";
import {
  portalDocumentFile,
  portalLabsAndDocuments,
  type PortalDocument,
  type PortalLabResult,
  type PortalPhysicianNote,
} from "@/features/portal/server/record";
import { portalBookingOptions, type BookingPerson } from "@/features/portal/server/booking";
import {
  portalFormsDue,
  portalFormsForAppointment,
  type PortalAppointmentForms,
  type PortalFormsDue,
} from "@/features/portal/server/forms";
import { profileFromMetadata, type PatientProfile } from "@/features/portal/patient-profile";
import { deliverProfile } from "@/features/portal/server/profile";
import { readPrescriptionLines } from "@/features/scribe/server/prescription-lines";
import { inArray } from "drizzle-orm";

import {
  runWithAuditedPatientContext,
  type PatientPortalContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";
import { toE164 } from "@/lib/phone";

// Patient portal reads (TASK-059, FR-025). Own-data only: the patient
// context (0032 policies) can see nothing but the caller's own rows, and
// binding uses ONLY Clerk-VERIFIED identifiers. Everything here is
// read-only — the portal displays the record, it never edits it.

export type PortalVisit = {
  visitId: string;
  date: string; // ISO
  practiceName: string;
  physicianName: string;
  summary: string | null; // plain-language summary (TASK-058), if generated
};

export type PortalPrescription = {
  id: string;
  date: string; // ISO
  practiceName: string;
  lines: { drug: string; dose: string | null; frequency: string | null; duration: string | null }[];
};

export type PortalConsent = {
  kind: string;
  grantedAt: string;
  revokedAt: string | null;
  practiceName: string;
};

export type PortalRecord = {
  patientId: string;
  patientName: string;
  /** The account holder (self) or a Persoană în grijă (care), #82. */
  relation: "self" | "care";
  visits: PortalVisit[];
  prescriptions: PortalPrescription[];
  consents: PortalConsent[];
  /** Confirmed by a Medic, as the lab printed them (#91). */
  labs: PortalLabResult[];
  /** What the cabinet issued: scrisori, trimiteri, adeverințe (#91). */
  documents: PortalDocument[];
  /** Note de la medic (#92). */
  notes: PortalPhysicianNote[];
};

// Verified identifiers only — Clerk marks each email/phone with a
// verification status; unverified entries never reach the bind policy.
export async function portalContextFromClerk(): Promise<PatientPortalContext | null> {
  // The demo shows the portal as its Pacient persona, never the visitor (#95).
  if (isDemo()) return demoPatientPortalContext();
  const user = await currentUser();
  if (!user) return null;
  const verifiedEmail = user.emailAddresses.find(
    (e) => e.verification?.status === "verified",
  )?.emailAddress;
  const verifiedPhone = user.phoneNumbers.find(
    (p) => p.verification?.status === "verified",
  )?.phoneNumber;
  const e164 = verifiedPhone ? toE164(verifiedPhone) : null;
  return {
    clerkUserId: user.id,
    email: verifiedEmail?.toLowerCase(),
    phone: e164 ?? undefined,
    phoneHash: e164
      ? createHash("sha256").update(e164).digest("hex")
      : undefined,
  };
}

/** The people on the account's email still waiting for an answer (#83). */
export async function getLinkQuestions(): Promise<LinkQuestion[]> {
  const ctx = await portalContextFromClerk();
  return ctx ? listLinkQuestions(ctx) : [];
}

/** The account's Programări, read-only (#142). */
export async function getPortalAppointments(): Promise<PortalAppointment[]> {
  const ctx = await portalContextFromClerk();
  return ctx ? listPortalAppointments(ctx) : [];
}

/** Everyone the account sees, with their cabinets: the start of the portal (#82). */
export async function getPortalFamily(): Promise<PortalPerson[]> {
  const ctx = await portalContextFromClerk();
  return ctx ? listPortalFamily(ctx) : [];
}

/** What the portal shows an account without a record yet (spec #1, D13). */
export async function getPortalLinkState(): Promise<PortalLinkState> {
  const ctx = await portalContextFromClerk();
  return ctx ? portalLinkState(ctx) : "none";
}

type VisitRow = {
  id: string;
  practice_id: string;
  physician_id: string;
  visit_at: string | Date;
  summary: string | null;
};
type PrescriptionRow = {
  id: string;
  practice_id: string;
  created_at: string | Date;
};
type ConsentRow = {
  kind: string;
  practice_id: string;
  granted_at: string | Date;
  revoked_at: string | Date | null;
};

/**
 * The record of one Pacient of the account: the holder by default, or the
 * Persoană în grijă named by `patientId` (#82). Null when the account is not
 * linked to that Pacient: the page answers as if there were no record.
 */
export async function getPortalRecord(patientId?: string): Promise<PortalRecord | null> {
  const ctx = await portalContextFromClerk();
  if (!ctx) return null;

  const data = await runWithAuditedPatientContext(
    ctx,
    { action: "portal.read", resourceTable: "tier2.visits" },
    async (tx, patient) => {
      const visits = (await tx.execute(sql`
        select v.id, v.practice_id, v.physician_id,
               coalesce(v.started_at, v.created_at) as visit_at,
               s.summary
        from tier2.visits v
        left join tier2.visit_summaries s on s.visit_id = v.id
        where v.patient_id = ${patient.id}
          and v.status in ('confirmed', 'manual')
        order by visit_at desc
      `)) as unknown as VisitRow[];
      const prescriptions = (await tx.execute(sql`
        select id, practice_id, created_at
        from tier2.prescriptions
        where patient_id = ${patient.id}
        order by created_at desc
      `)) as unknown as PrescriptionRow[];
      // W5-c: lines are rows now (tier2.prescription_line). One query for the
      // whole list — the jsonb column it replaces came back with the parent
      // row, so an N+1 here would be a regression this switchover introduced.
      const lines = await readPrescriptionLines(
        tx,
        prescriptions.map((p) => p.id),
      );
      const consents = (await tx.execute(sql`
        select kind, practice_id, granted_at, revoked_at
        from tier2.consents
        where patient_id = ${patient.id}
        order by granted_at desc
      `)) as unknown as ConsentRow[];
      return { patient, visits, prescriptions, lines, consents };
    },
    undefined,
    { patientId },
  );
  if (!data) return null;
  const extra = (await portalLabsAndDocuments(ctx, data.patient.id)) ?? { labs: [], documents: [], notes: [] };

  // Display names are tier1 (non-PHI): practice + physician lookups.
  const practiceIds = [
    ...new Set([
      ...data.visits.map((v) => v.practice_id),
      ...data.prescriptions.map((p) => p.practice_id),
      ...data.consents.map((c) => c.practice_id),
    ]),
  ];
  const physicianIds = [...new Set(data.visits.map((v) => v.physician_id))];
  const [practiceRows, memberRows] = await Promise.all([
    practiceIds.length
      ? db1
          .select({ id: practices.id, name: practices.name })
          .from(practices)
          .where(inArray(practices.id, practiceIds))
      : Promise.resolve([]),
    physicianIds.length
      ? db1
          .select({ id: members.id, name: members.displayName })
          .from(members)
          .where(inArray(members.id, physicianIds))
      : Promise.resolve([]),
  ]);
  const practiceName = new Map(practiceRows.map((p) => [p.id, p.name]));
  const physicianName = new Map(memberRows.map((m) => [m.id, m.name]));

  return {
    patientId: data.patient.id,
    patientName: data.patient.fullName,
    relation: data.patient.relation,
    visits: data.visits.map((v) => ({
      visitId: v.id,
      date: new Date(v.visit_at).toISOString(),
      practiceName: practiceName.get(v.practice_id) ?? "Cabinet medical",
      physicianName: physicianName.get(v.physician_id) ?? "Medic",
      summary: v.summary,
    })),
    prescriptions: data.prescriptions.map((p) => ({
      id: p.id,
      date: new Date(p.created_at).toISOString(),
      practiceName: practiceName.get(p.practice_id) ?? "Cabinet medical",
      lines: data.lines.get(p.id) ?? [],
    })),
    consents: data.consents.map((c) => ({
      kind: c.kind,
      grantedAt: new Date(c.granted_at).toISOString(),
      revokedAt: c.revoked_at ? new Date(c.revoked_at).toISOString() : null,
      practiceName: practiceName.get(c.practice_id) ?? "Cabinet medical",
    })),
    labs: extra.labs,
    documents: extra.documents,
    notes: extra.notes,
  };
}

/** An issued document's PDF (#91): the holder's, or a Persoană în grijă's with `patientId`. */
export async function getDocumentForPdf(documentId: string, patientId?: string): Promise<{ title: string; bytes: Uint8Array } | null> {
  const ctx = await portalContextFromClerk();
  if (!ctx) return null;
  return portalDocumentFile(ctx, documentId, patientId);
}

export type PrescriptionPdfData = {
  practiceName: string;
  physicianName: string;
  /** Frozen on the prescription (0083); the profile value for older rows. */
  parafa: string | null;
  patientName: string;
  date: string; // ISO
  lines: PortalPrescription["lines"];
};

// Own-data PDF source: RLS guarantees a foreign id resolves to zero rows —
// the route 404s, which is exactly the FR-025 verify.
export async function getPrescriptionForPdf(
  prescriptionId: string,
  /** The Persoană în grijă the prescription belongs to (#82); the holder when absent. */
  patientId?: string,
): Promise<PrescriptionPdfData | null> {
  const ctx = await portalContextFromClerk();
  if (!ctx) return null;

  const data = await runWithAuditedPatientContext(
    ctx,
    {
      action: "prescription.read",
      resourceTable: "tier2.prescriptions",
      resourceId: prescriptionId,
    },
    async (tx, patient) => {
      const rows = (await tx.execute(sql`
        select id, practice_id, physician_id, created_at, signer_parafa
        from tier2.prescriptions
        where id = ${prescriptionId} and patient_id = ${patient.id}
        limit 1
      `)) as unknown as (PrescriptionRow & {
        physician_id: string;
        signer_parafa: string | null;
      })[];
      if (!rows[0]) return null;
      const lines = await readPrescriptionLines(tx, [rows[0].id]);
      return { row: rows[0], lines: lines.get(rows[0].id) ?? [], patient };
    },
    undefined,
    { patientId },
  );
  if (!data) return null;

  const [[practice], [physician]] = await Promise.all([
    db1
      .select({ name: practices.name })
      .from(practices)
      .where(inArray(practices.id, [data.row.practice_id])),
    db1
      .select({ name: members.displayName, parafa: members.parafa })
      .from(members)
      .where(inArray(members.id, [data.row.physician_id])),
  ]);
  return {
    practiceName: practice?.name ?? "Cabinet medical",
    physicianName: physician?.name ?? "Medic",
    parafa: data.row.signer_parafa ?? physician?.parafa ?? null,
    patientName: data.patient.fullName,
    date: new Date(data.row.created_at).toISOString(),
    lines: data.lines,
  };
}

/** The account's own profile (#85), or null when it has none yet. */
export async function getMyProfile(): Promise<PatientProfile | null> {
  // The demo Pacient has no Clerk account to keep a profile in (#95).
  if (isDemo()) return null;
  const user = await currentUser();
  return user ? profileFromMetadata(user.privateMetadata) : null;
}

/**
 * Send the profile to the cabinets of records linked since it was last sent
 * (#85). Best effort: the portal opens even when it fails, and it is tried
 * again on the next visit.
 */
export async function deliverMyProfile(): Promise<void> {
  if (isDemo()) return;
  try {
    const [user, ctx] = await Promise.all([currentUser(), portalContextFromClerk()]);
    if (user && ctx) await deliverProfile(ctx, user.privateMetadata);
  } catch (err) {
    console.error("[portal] sending the profile to the cabinets failed:", err instanceof Error ? err.message : err);
  }
}

/** A Teleconsultație's information and acceptance for its portal page (#252); null otherwise. */
export async function getMyTeleconsult(appointmentId: string): Promise<TeleconsultBlock | null> {
  const ctx = await portalContextFromClerk();
  if (!ctx) return null;
  const appt = await ownPortalAppointment(ctx, appointmentId);
  return appt ? teleconsultBlock(ctx, appt) : null;
}

/** One Programare of the account (#86), or null when it is not one of its own. */
export async function getMyAppointment(appointmentId: string): Promise<PortalAppointmentDetail | null> {
  const ctx = await portalContextFromClerk();
  return ctx ? getPortalAppointment(ctx, appointmentId) : null;
}

/** «Mut»: the free hours of that Programare (#86). */
export async function getMyAppointmentFreeSlots(appointmentId: string): Promise<FreeSlotsResult> {
  const ctx = await portalContextFromClerk();
  return ctx ? portalFreeSlots(ctx, appointmentId) : { ok: false, reason: "invalid" };
}

/** «Programare nouă» (#87): who the account may book for, where, and what. */
export async function getBookingOptions(): Promise<BookingPerson[]> {
  const ctx = await portalContextFromClerk();
  return ctx ? portalBookingOptions(ctx) : [];
}

/** The forms one Programare of the account still owes (#88). */
export async function getMyAppointmentForms(appointmentId: string): Promise<PortalAppointmentForms | null> {
  const ctx = await portalContextFromClerk();
  return ctx ? portalFormsForAppointment(ctx, appointmentId) : null;
}

/** What each Programare of the account still owes (#88). */
export async function getMyFormsDue(): Promise<PortalFormsDue[]> {
  const ctx = await portalContextFromClerk();
  return ctx ? portalFormsDue(ctx) : [];
}

/** The follow-ups the family still has to answer (#93). */
export async function getMyFollowupsDue(): Promise<PortalFollowup[]> {
  const ctx = await portalContextFromClerk();
  return ctx ? portalFollowupsDue(ctx) : [];
}

/** One follow-up waiting for an answer from this account (#93). */
export async function getMyFollowup(followupId: string): Promise<PortalFollowup | null> {
  const ctx = await portalContextFromClerk();
  return ctx ? getPortalFollowup(ctx, followupId) : null;
}
