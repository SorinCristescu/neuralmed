import "server-only";

import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { resolveOwnPatient, type AmbiguousCandidate, type PatientRef } from "@/features/assistant/server/tools.read";
import { listIssuedDocumentsForContext } from "@/features/documents/server/issued";
import { listLabDocumentsForContext } from "@/features/lab/server/documents";
import { listAllergiesForPrescribing } from "@/features/patients/server/allergies";
import { getMedicalRecordForContext } from "@/features/patients/server/medical-record";
import { getPreVisitBriefForContext } from "@/features/scribe/server/brief";
import { intakesFor } from "@/features/scribe/server/capture";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";

// The assistant's clinical reads beyond the visit summary (ticket #100, spec
// #67, 3.5): medication, allergies, diagnoses, documents and pre-visit form
// answers. Each one sits on the reader the app already uses for that tab, so
// the assistant and the screen can never disagree.
//
// The same rules as every patient tool (tools.read.ts):
//   - the doctor's own patients only (resolveOwnPatient), never a colleague's
//     or another cabinet's;
//   - clinical staff only: a member without a clinical role gets "forbidden";
//   - no identity data — no phone, CNP, birth date, address, ID document or
//     insurance number. The readers' identity parts are dropped here, and a
//     form answer bound to the identity or insurance part of the record, or
//     that names a contact, never leaves.

type NotOk =
  | { kind: "forbidden" }
  | { kind: "not_found" }
  | { kind: "ambiguous"; candidates: AmbiguousCandidate[] };

const FORBIDDEN = { kind: "forbidden" as const };

async function onePatient(
  ctx: PracticeContext,
  ref: PatientRef,
): Promise<{ id: string; fullName: string } | NotOk> {
  if (ctx.clinicalRole !== "physician") return FORBIDDEN;
  const { candidates } = await resolveOwnPatient(ctx, ref);
  if (candidates.length === 0) return { kind: "not_found" };
  if (candidates.length > 1) {
    return {
      kind: "ambiguous",
      candidates: candidates.map((c) => ({
        id: c.id,
        fullName: c.fullName,
        lastVisitLocal: c.lastVisitLocal,
        nextAppointmentLocal: c.nextAppointmentLocal,
      })),
    };
  }
  return { id: candidates[0].id, fullName: candidates[0].fullName };
}

const isNotOk = (p: { id: string; fullName: string } | NotOk): p is NotOk => "kind" in p;

const dateRo = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("ro-RO", { timeZone: "Europe/Bucharest" }) : null;

// --- medication ------------------------------------------------------------

export async function getPatientMedication(ctx: PracticeContext, ref: PatientRef) {
  const p = await onePatient(ctx, ref);
  if (isNotOk(p)) return p;
  const record = await getMedicalRecordForContext(ctx, p.id);
  const med = (m: (typeof record.medication)[number]) => ({
    name: m.name,
    dci: m.dci,
    dose: m.dose,
    frequency: m.frequency,
    route: m.route,
    since: dateRo(m.startedOn),
    until: dateRo(m.endedOn),
    prescribedExternally: m.prescribedExternally,
  });
  const supp = (s: (typeof record.supplements)[number]) => ({
    name: s.name,
    dose: s.dose,
    since: dateRo(s.startedOn),
    until: dateRo(s.endedOn),
  });
  return {
    kind: "ok" as const,
    patientName: p.fullName,
    current: record.medication.map(med),
    stopped: record.stoppedMedication.map(med),
    supplements: record.supplements.map(supp),
    stoppedSupplements: record.stoppedSupplements.map(supp),
  };
}

// --- allergies ---------------------------------------------------------------

export async function getPatientAllergies(ctx: PracticeContext, ref: PatientRef) {
  const p = await onePatient(ctx, ref);
  if (isNotOk(p)) return p;
  // The prescribing list: active ones, anaphylaxis first, a patient's
  // declaration included and marked (allergies.ts — a safety signal is never
  // hidden behind confirmation).
  const [active, record] = await Promise.all([
    listAllergiesForPrescribing(ctx, p.id),
    getMedicalRecordForContext(ctx, p.id),
  ]);
  return {
    kind: "ok" as const,
    patientName: p.fullName,
    allergies: active.map((a) => ({
      allergen: a.allergenText,
      type: a.allergenType,
      reaction: a.reactionText,
      severity: a.severity,
      confirmed: a.confirmed,
      ...(a.confirmed ? {} : { note: "declarat de pacient, neconfirmat" }),
    })),
    refuted: record.refutedAllergies.map((a) => ({
      allergen: a.allergenText,
      reason: a.reason,
      on: dateRo(a.deactivatedAt),
    })),
  };
}

// --- diagnoses ---------------------------------------------------------------

export async function getPatientDiagnoses(ctx: PracticeContext, ref: PatientRef) {
  const p = await onePatient(ctx, ref);
  if (isNotOk(p)) return p;
  const [record, brief] = await Promise.all([
    getMedicalRecordForContext(ctx, p.id),
    getPreVisitBriefForContext(ctx, { patientId: p.id, limit: 10 }),
  ]);
  const item = (h: (typeof record.history)[number]) => ({
    category: h.category,
    description: h.description,
    icd10: h.icd10Code,
    since: dateRo(h.onsetDate),
    resolved: dateRo(h.resolvedDate),
  });
  return {
    kind: "ok" as const,
    patientName: p.fullName,
    // The cumulative record (Fișa medicală): conditions and their history.
    record: record.history.map(item),
    resolved: record.resolvedHistory.map(item),
    // ICD-10 diagnoses of the doctor's own confirmed visits, newest first.
    byVisit: brief.visits
      .filter((v) => v.diagnoses.length > 0)
      .map((v) => ({ date: dateRo(v.confirmedAt), diagnoses: v.diagnoses })),
  };
}

// --- documents ---------------------------------------------------------------

export async function getPatientDocuments(ctx: PracticeContext, ref: PatientRef) {
  const p = await onePatient(ctx, ref);
  if (isNotOk(p)) return p;
  const [issued, files] = await Promise.all([
    listIssuedDocumentsForContext(ctx, p.id),
    listLabDocumentsForContext(ctx, { patientId: p.id }),
  ]);
  const issuedIds = new Set(issued.map((d) => d.id));
  return {
    kind: "ok" as const,
    patientName: p.fullName,
    // What the cabinet issued (letters, referrals, certificates)…
    issued: issued.map((d) => ({ title: d.title, date: dateRo(d.issuedAt) })),
    // …and every other file in the record (lab reports, imaging, letters
    // from elsewhere). Titles and dates only: the content is not read.
    files: files
      .filter((f) => !issuedIds.has(f.id))
      .map((f) => ({ title: f.fileName, date: dateRo(f.createdAt) })),
  };
}

// --- form answers --------------------------------------------------------------

// A form answer that names who the patient is, or how to reach them, never
// leaves: bound to the identity or insurance part of the record, or keyed or
// labelled like a contact or an identifier.
const IDENTITY_KEY = /(cnp|telefon|phone|e-?mail|adres|address|nume|prenume|name|nastere|naștere|birth|act_|buletin|pasaport|pașaport|cod_asigurat|asigurat_nr|iban)/i;

function identityField(field: { key: string; label?: string; recordTarget?: string }): boolean {
  if (field.recordTarget?.startsWith("identity.") || field.recordTarget?.startsWith("insurance.")) return true;
  return IDENTITY_KEY.test(field.key) || IDENTITY_KEY.test(field.label ?? "");
}

function answerText(value: unknown, codeLabels: Record<string, string>): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (Array.isArray(value)) {
    const parts = value
      .map((v) => (typeof v === "string" ? (codeLabels[v] ?? v.replace(/^free:/, "")) : String(v)))
      .filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }
  if (typeof value === "boolean") return value ? "da" : "nu";
  if (typeof value === "string") return codeLabels[value] ?? value;
  return String(value);
}

export async function getPatientFormAnswers(ctx: PracticeContext, ref: PatientRef) {
  const p = await onePatient(ctx, ref);
  if (isNotOk(p)) return p;
  // The patient's appointments with me: their pre-visit questionnaires.
  const appts = await db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, ctx.practiceId),
        eq(appointments.physicianId, ctx.memberId),
        eq(appointments.patientRef, p.id),
      ),
    );
  if (appts.length === 0) return { kind: "ok" as const, patientName: p.fullName, forms: [] };
  const responses = (await runWithAuditedPracticeContext(
    ctx,
    { action: "intake.read", resourceTable: "tier2.intake_responses", patientId: p.id },
    (tx) =>
      tx.execute(sql`
        select responses, template_version_id, submitted_at
        from tier2.intake_responses
        where practice_id = ${ctx.practiceId}
          and appointment_ref in (${sql.join(appts.map((a) => sql`${a.id}`), sql`, `)})
        order by submitted_at desc
        limit 5
      `),
  )) as unknown as { responses: Record<string, unknown>; template_version_id: string; submitted_at: string | Date }[];
  const intakes = await intakesFor(ctx.practiceId, responses);
  return {
    kind: "ok" as const,
    patientName: p.fullName,
    forms: intakes.map((f) => ({
      title: f.title,
      date: dateRo(f.submittedAt),
      answers: f.schema.fields
        .filter((field) => field.type !== "section" && !identityField(field))
        .flatMap((field) => {
          const text = answerText(f.values[field.key], f.codeLabels);
          return text ? [{ question: field.label, answer: text }] : [];
        }),
    })),
  };
}

export const CLINICAL_TOOL_NAMES = new Set([
  "getPatientMedication",
  "getPatientAllergies",
  "getPatientDiagnoses",
  "getPatientDocuments",
  "getPatientFormAnswers",
]);

export async function executeClinicalTool(
  ctx: PracticeContext,
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const ref = input as PatientRef;
  switch (name) {
    case "getPatientMedication":
      return getPatientMedication(ctx, ref);
    case "getPatientAllergies":
      return getPatientAllergies(ctx, ref);
    case "getPatientDiagnoses":
      return getPatientDiagnoses(ctx, ref);
    case "getPatientDocuments":
      return getPatientDocuments(ctx, ref);
    case "getPatientFormAnswers":
      return getPatientFormAnswers(ctx, ref);
    default:
      throw new Error(`unknown clinical tool: ${name}`);
  }
}
