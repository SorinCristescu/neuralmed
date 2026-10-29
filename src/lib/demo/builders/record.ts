import { docFilePath, labFilePath } from "@/lib/demo/files";

export { docFilePath, labFilePath };
import "server-only";

import { createHash } from "node:crypto";

import type {
  BlueprintAgendaPatient,
  BlueprintPatient,
  BlueprintScenarioPatient,
  DemoAt,
  DemoPhysicianKey,
} from "@/lib/demo/blueprint";
import type { CnasClass } from "@/lib/demo/blueprint/types";
import { json, textArray, type Row } from "@/lib/demo/builders/bulk";
import { medicationLines, noteFieldRows, noteFieldsJson, noteValues } from "@/lib/demo/builders/notes";

// Row builders for one demo patient's record — the shapes of
// scripts/seed-patient-record.ts, as pure functions so the seeder can bulk
// insert them. Every id is generated here (no RETURNING), every moment comes
// from the blueprint (`at` → instant via the context).

export type RecordContext = {
  practiceId: string;
  physicianId: Record<DemoPhysicianKey, string>;
  parafa: Record<DemoPhysicianKey, string | null>;
  /** ISO instant of a blueprint moment. */
  instant: (at: DemoAt) => string;
  /** "YYYY-MM-DD" of a day offset. */
  date: (day: number) => string;
  newId: () => string;
  /** tier1.icd10_codes label (or the blueprint fallback). */
  icdLabel: (code: string) => string;
  /** tier1.specialty has this code (referral FK). */
  hasSpecialty: (code: string) => boolean;
  /** Storage prefix of the shared static files, e.g. "demo-blueprint/v1". */
  filePrefix: string;
  /** NOTE template version id per physician. */
  noteTemplateVersionId: Record<DemoPhysicianKey, string>;
};

export type Identity = { cnp: string; phone: string; email: string };

/** What a patient row holds for contact: a scenario patient may lack each (#19). */
export type PatientIdentity = { cnp: string | null; phone: string | null; email: string | null };

const minutesLater = (iso: string, minutes: number) => new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Stable storage paths of the shared static files (names do not re-date). */

const AGENDA_STREETS = ["Str. Memorandumului", "Str. Avram Iancu", "Calea Turzii", "Str. Primăverii", "Bd. Eroilor", "Str. Teodor Mihali", "Calea Florești", "Str. Pădurii"];

// ---------------------------------------------------------------------------
// Identity: patient, practice link, consents, insurance
// ---------------------------------------------------------------------------

export type IdentityRows = {
  patients: Row[];
  practicePatient: Row[];
  consents: Row[];
  insurance: Row[];
};

export function emptyIdentityRows(): IdentityRows {
  return { patients: [], practicePatient: [], consents: [], insurance: [] };
}

function patientRow(input: {
  id: string;
  practiceId: string;
  firstName: string;
  familyName: string;
  sex: "M" | "F";
  dob: string | null;
  identity: PatientIdentity;
  idDocType: string | null;
  idDoc: string | null;
  address: string | null;
  city: string | null;
  county: string | null;
  postcode: string | null;
  guardian: unknown;
  createdAt: string;
}): Row {
  return {
    id: input.id,
    first_name: input.firstName,
    family_name: input.familyName,
    full_name: `${input.firstName} ${input.familyName}`,
    phone: input.identity.phone,
    email: input.identity.email,
    cnp: input.identity.cnp,
    // cnp_valid gates the partial unique index on cnp (0061): the demo CNPs
    // are checksum-valid by construction (identity.ts).
    cnp_valid: input.identity.cnp === null ? null : true,
    date_of_birth: input.dob,
    sex: input.sex,
    citizenship: input.identity.cnp === null ? null : "română",
    id_doc_type: input.idDocType,
    id_doc_number: input.idDoc,
    address_line: input.address,
    address_city: input.city,
    address_county: input.county,
    address_postcode: input.postcode,
    legal_guardian: input.guardian === null ? null : json(input.guardian),
    created_by_practice_id: input.practiceId,
    created_at: input.createdAt,
    updated_at: input.createdAt,
  };
}

export function consentRows(ctx: RecordContext, patientId: string, grantedAt: string, collectedBy: string, kinds: string[]): Row[] {
  return kinds.map((kind) => ({
    id: ctx.newId(),
    patient_id: patientId,
    practice_id: ctx.practiceId,
    kind,
    granted_at: grantedAt,
    method: "in_office",
    legal_basis: kind === "gdpr_health_data" ? "art_9_2_a" : "art_6_1_a",
    document_version: "v1.0",
    collected_by: collectedBy,
  }));
}

/**
 * When a first-time patient (no consultation of ours yet: a scribe patient
 * seen today for the first time) was registered: the day before the
 * earliest referral, letter or lab they came with.
 */
function registeredAt(ctx: RecordContext, p: BlueprintPatient): string {
  const day = Math.min(-1, ...p.issued.map((d) => d.at.day), ...p.labs.map((l) => l.collected)) - 1;
  return ctx.instant({ day, time: "10:00" });
}

export function documentedIdentityRows(ctx: RecordContext, p: BlueprintPatient, patientId: string, identity: Identity, out: IdentityRows): void {
  const physicianId = ctx.physicianId[p.physician];
  const seen = p.visits.length > 0;
  const first = seen ? ctx.instant(p.visits[0].at) : registeredAt(ctx, p);
  // Not seen yet: no last visit; insurance checked when they registered.
  const last = seen ? ctx.instant(p.visits[p.visits.length - 1].at) : null;
  out.patients.push(
    patientRow({
      id: patientId,
      practiceId: ctx.practiceId,
      firstName: p.firstName,
      familyName: p.familyName,
      sex: p.sex,
      dob: ctx.date(p.dob),
      identity,
      idDocType: p.guardian ? "other" : "CI",
      idDoc: p.idDoc,
      address: p.address,
      city: p.city,
      county: p.county,
      postcode: p.postcode,
      // The Aparținător as the app writes it: name, relation, phone (#9).
      guardian: p.guardian ? { ...p.guardian, phone: identity.phone } : null,
      createdAt: minutesLater(first, -20),
    }),
  );
  out.practicePatient.push({
    practice_id: ctx.practiceId,
    patient_id: patientId,
    first_seen_at: first,
    last_seen_at: last,
    family_doctor: p.familyDoctor,
    internal_code: p.internalCode,
    status: "active",
  });
  // All three — audio_recording too, so the scribe may record.
  out.consents.push(...consentRows(ctx, patientId, minutesLater(first, -15), physicianId, ["gdpr_contact", "gdpr_health_data", "audio_recording"]));
  const insured = p.cnas !== "uninsured";
  out.insurance.push({
    id: ctx.newId(),
    patient_id: patientId,
    practice_id: ctx.practiceId,
    insured,
    house_code: p.insurance.house,
    category: p.insurance.category,
    exemption_basis: p.insurance.exemption,
    valid_from: ctx.date(p.insurance.validFrom),
    valid_to: p.insurance.validTo === null ? null : ctx.date(p.insurance.validTo),
    verified_at: minutesLater(last ?? first, -10),
    verified_source: "CNAS PIAS",
    recorded_by: physicianId,
    recorded_at: minutesLater(last ?? first, -10),
  });
  if (p.pastInsurance) {
    const pi = p.pastInsurance;
    out.insurance.push({
      id: ctx.newId(),
      patient_id: patientId,
      practice_id: ctx.practiceId,
      insured: true,
      house_code: pi.house,
      category: pi.category,
      exemption_basis: pi.exemption,
      valid_from: ctx.date(pi.from),
      valid_to: ctx.date(pi.to),
      verified_at: ctx.instant(pi.verifiedAt),
      verified_source: "CNAS PIAS",
      recorded_by: physicianId,
      recorded_at: ctx.instant(pi.verifiedAt),
    });
  }
}

export function agendaIdentityRows(ctx: RecordContext, a: BlueprintAgendaPatient, patientId: string, identity: Identity, todayYear: number, out: IdentityRows): void {
  const registered = ctx.instant({ day: -14 - (a.index % 50), time: "10:00" });
  const year = Number(ctx.date(a.dob).slice(0, 4));
  const age = todayYear - year;
  out.patients.push(
    patientRow({
      id: patientId,
      practiceId: ctx.practiceId,
      firstName: a.firstName,
      familyName: a.familyName,
      sex: a.sex,
      dob: ctx.date(a.dob),
      identity,
      idDocType: age < 14 ? "other" : "CI",
      idDoc: age < 14 ? `Certificat de naștere N ${300000 + a.index * 37}` : `CJ ${String(100000 + a.index * 7919).slice(0, 6)}`,
      address: `${AGENDA_STREETS[a.index % AGENDA_STREETS.length]} nr. ${1 + (a.index % 97)}`,
      city: "Cluj-Napoca",
      county: "Cluj",
      postcode: "400000",
      guardian: null,
      createdAt: registered,
    }),
  );
  out.practicePatient.push(newcomerLink(ctx, patientId, a.physician, registered, 3000 + a.index));
  out.consents.push(...consentRows(ctx, patientId, registered, ctx.physicianId[a.physician], ["gdpr_contact", "gdpr_health_data"]));
  out.insurance.push(registrationInsurance(ctx, patientId, a.cnas, age, registered));
}

/** The cabinet link of a patient registered and not seen yet. */
function newcomerLink(ctx: RecordContext, patientId: string, physician: DemoPhysicianKey, registered: string, code: number): Row {
  return {
    practice_id: ctx.practiceId,
    patient_id: patientId,
    first_seen_at: registered,
    last_seen_at: null,
    family_doctor: physician === "doctor" ? "Dr. Ioana Marin" : null,
    internal_code: `${physician === "owner" ? "CAP" : "MF"}-${String(code).padStart(5, "0")}`,
    status: "active",
  };
}

/** The CNAS answer checked at registration, for this calendar year. */
function registrationInsurance(ctx: RecordContext, patientId: string, cnas: CnasClass, age: number, registered: string): Row {
  const year = ctx.date(0).slice(0, 4);
  return {
    id: ctx.newId(),
    patient_id: patientId,
    practice_id: ctx.practiceId,
    insured: cnas !== "uninsured",
    house_code: "CJ",
    category: cnas === "uninsured" ? "neasigurat" : age < 18 ? "copil sub 18 ani" : age >= 65 ? "pensionar" : "salariat",
    exemption_basis: null,
    valid_from: `${year}-01-01`,
    valid_to: cnas === "uninsured" ? null : `${year}-12-31`,
    verified_at: registered,
    verified_source: "CNAS PIAS",
    recorded_by: null,
    recorded_at: registered,
  };
}

/**
 * A scenario patient (#19): what the desk, the Recepția AI or «Pacient sosit»
 * writes on registration. Contact and health-data consents only when signed;
 * insurance only once the CNP is known (the CNAS lookup needs it).
 */
export function scenarioIdentityRows(
  ctx: RecordContext,
  s: BlueprintScenarioPatient,
  patientId: string,
  identity: PatientIdentity,
  registered: string,
  out: IdentityRows,
): void {
  const todayYear = Number(ctx.date(0).slice(0, 4));
  const age = s.dob === null ? null : todayYear - Number(ctx.date(s.dob).slice(0, 4));
  const minor = age !== null && age < 18;
  out.patients.push(
    patientRow({
      id: patientId,
      practiceId: ctx.practiceId,
      firstName: s.firstName,
      familyName: s.familyName,
      sex: s.sex,
      dob: s.dob === null ? null : ctx.date(s.dob),
      identity,
      idDocType: s.hasCnp ? (minor ? "other" : "CI") : null,
      idDoc: s.hasCnp ? (minor ? `Certificat de naștere N ${400000 + s.index * 37}` : `CJ ${String(200000 + s.index * 7919).slice(0, 6)}`) : null,
      address: s.hasCnp ? `${AGENDA_STREETS[s.index % AGENDA_STREETS.length]} nr. ${1 + (s.index % 97)}` : null,
      city: s.hasCnp ? "Cluj-Napoca" : null,
      county: s.hasCnp ? "Cluj" : null,
      postcode: s.hasCnp ? "400000" : null,
      guardian: s.guardian ? { ...s.guardian, phone: identity.phone } : null,
      createdAt: registered,
    }),
  );
  out.practicePatient.push(newcomerLink(ctx, patientId, s.physician, registered, 5000 + s.index));
  if (s.consents) {
    out.consents.push(...consentRows(ctx, patientId, registered, ctx.physicianId[s.physician], ["gdpr_contact", "gdpr_health_data"]));
  }
  if (s.hasCnp && age !== null) out.insurance.push(registrationInsurance(ctx, patientId, s.cnas, age, registered));
}

// ---------------------------------------------------------------------------
// The clinical record of one documented patient (physician-owned rows)
// ---------------------------------------------------------------------------

export type ClinicalRows = {
  visits: Row[];
  vitals: Row[];
  diagnoses: Row[];
  notes: Row[];
  noteFields: Row[];
  prescriptions: Row[];
  prescriptionLines: Row[];
  summaries: Row[];
  allergies: Row[];
  history: Row[];
  medication: Row[];
  supplements: Row[];
  labDocuments: Row[];
  labResults: Row[];
  referrals: Row[];
  certificates: Row[];
};

export function emptyClinicalRows(): ClinicalRows {
  return {
    visits: [],
    vitals: [],
    diagnoses: [],
    notes: [],
    noteFields: [],
    prescriptions: [],
    prescriptionLines: [],
    summaries: [],
    allergies: [],
    history: [],
    medication: [],
    supplements: [],
    labDocuments: [],
    labResults: [],
    referrals: [],
    certificates: [],
  };
}

function route(name: string): string {
  if (/sublingual/i.test(name)) return "sublinguală";
  if (/inhal|turbuhaler/i.test(name)) return "inhalatorie";
  return "orală";
}

/**
 * Everything physician-owned (and the cumulative record, written in the same
 * physician's context) for one documented patient. `appointment(ref)` gives
 * the seeded appointment of past consultation i: `visit:<key>:<i>`.
 */
export function clinicalRows(input: {
  ctx: RecordContext;
  patient: BlueprintPatient;
  patientId: string;
  appointment: (i: number) => { id: string; startsAt: string; endsAt: string };
  out: ClinicalRows;
}): void {
  const { ctx, patient: p, patientId, out } = input;
  const physician = p.physician;
  const physicianId = ctx.physicianId[physician];
  const parafa = ctx.parafa[physician];
  const specialty = physician === "owner" ? "cardiologie" : "medicina_familie";
  const firstSeen = p.visits.length > 0 ? input.appointment(0).startsAt : registeredAt(ctx, p);

  const visitIds: string[] = [];
  const noteIds: string[] = [];

  p.visits.forEach((v, i) => {
    const appt = input.appointment(i);
    const visitId = ctx.newId();
    const noteId = ctx.newId();
    visitIds.push(visitId);
    noteIds.push(noteId);
    const startedAt = appt.startsAt;
    const endedAt = appt.endsAt;
    out.visits.push({
      id: visitId,
      practice_id: ctx.practiceId,
      physician_id: physicianId,
      patient_id: patientId,
      appointment_id: appt.id,
      note_template_version_id: ctx.noteTemplateVersionId[physician],
      status: "confirmed",
      started_at: startedAt,
      ended_at: endedAt,
      draft_ready_at: null,
      specialty_code: specialty,
      setting: "office",
      reason_text: v.reason,
      recording_consent_shown: true,
      confirmed_by: physicianId,
      confirmed_at: endedAt,
      created_at: startedAt,
      updated_at: endedAt,
    });
    const vt = v.vitals;
    out.vitals.push({
      visit_id: visitId,
      practice_id: ctx.practiceId,
      patient_id: patientId,
      systolic_mmhg: vt.sys,
      diastolic_mmhg: vt.dia,
      heart_rate_bpm: vt.hr,
      temperature_c: vt.temp,
      spo2_percent: vt.spo2,
      weight_kg: vt.weight,
      height_cm: vt.height,
      bmi: Number((vt.weight / (vt.height / 100) ** 2).toFixed(1)),
      glycemia_mgdl: vt.glycemia ?? null,
      measured_at: startedAt,
      recorded_by: physicianId,
      confirmed_by: physicianId,
      confirmed_at: endedAt,
    });
    const selections = v.diagnoses.map((d) => ({ code: d.code, name: ctx.icdLabel(d.code) }));
    for (const d of v.diagnoses) {
      out.diagnoses.push({
        id: ctx.newId(),
        visit_id: visitId,
        practice_id: ctx.practiceId,
        icd10_code: d.code,
        icd10_label: ctx.icdLabel(d.code),
        rank: d.rank,
        certainty: d.certainty,
        confirmed_by: physicianId,
        confirmed_at: endedAt,
        created_at: endedAt,
      });
    }
    const controlDate = v.controlInDays ? ctx.date(v.at.day + v.controlInDays) : null;
    const values = noteValues({ physician, patient: p, visit: v, diagnoses: selections, confirmedAt: endedAt, controlDate });
    // IMMUTABLE once written (notes_immutable): inserted once, complete.
    out.notes.push({
      id: noteId,
      visit_id: visitId,
      practice_id: ctx.practiceId,
      physician_id: physicianId,
      patient_id: patientId,
      template_version_id: ctx.noteTemplateVersionId[physician],
      fields: json(noteFieldsJson(values)),
      icd10_codes: textArray(v.diagnoses.map((d) => d.code)),
      confirmed_by: physicianId,
      confirmed_at: endedAt,
      created_at: endedAt,
    });
    out.noteFields.push(
      ...noteFieldRows({
        physician,
        visitId,
        practiceId: ctx.practiceId,
        physicianId,
        values,
        mode: { kind: "confirmed", at: endedAt },
        newId: ctx.newId,
      }),
    );
    if (v.rx.length > 0) {
      const rxId = ctx.newId();
      out.prescriptions.push({
        id: rxId,
        note_id: noteId,
        practice_id: ctx.practiceId,
        physician_id: physicianId,
        patient_id: patientId,
        visit_id: visitId,
        kind: v.rxKind,
        issued_at: endedAt,
        confirmed_by: physicianId,
        confirmed_at: endedAt,
        signer_parafa: parafa,
        created_at: endedAt,
      });
      medicationLines(v, endedAt).forEach((line, li) => {
        const rx = v.rx[li];
        out.prescriptionLines.push({
          id: ctx.newId(),
          prescription_id: rxId,
          practice_id: ctx.practiceId,
          physician_id: physicianId,
          patient_id: patientId,
          line_no: li + 1,
          commercial_name: line.drug,
          dci: rx.dci,
          dose: line.dose,
          frequency: line.frequency,
          duration_text: line.duration,
          duration_days: rx.days,
          quantity: rx.days,
          route: route(rx.name),
          sublist: v.rxKind === "compensated" ? "C1" : null,
          confirmed: true,
          confirmed_by: physicianId,
          confirmed_at: endedAt,
          created_at: endedAt,
        });
      });
    }
  });

  // --- portal summary of the last consultation ------------------------------
  if (p.summary) {
    const last = p.visits.length - 1;
    out.summaries.push({
      id: ctx.newId(),
      visit_id: visitIds[last],
      note_id: noteIds[last],
      practice_id: ctx.practiceId,
      physician_id: physicianId,
      patient_id: patientId,
      summary: p.summary.text,
      sent_at: ctx.instant(p.summary.at),
      created_at: ctx.instant(p.summary.at),
      updated_at: ctx.instant(p.summary.at),
    });
  }

  // --- the cumulative record ("Fișa") -----------------------------------------
  for (const a of p.allergies) {
    out.allergies.push({
      id: ctx.newId(),
      patient_id: patientId,
      practice_id: ctx.practiceId,
      allergen_code: a.code ?? null,
      atc_code: a.atc ?? null,
      allergen_text: a.text,
      allergen_type: a.type,
      reaction_code: a.reactionCode ?? null,
      reaction_text: a.reaction,
      severity: a.severity,
      onset_date: a.onset === null ? null : ctx.date(a.onset),
      notes: a.notes || null,
      status: "active",
      deactivated_by: null,
      deactivated_at: null,
      deactivation_reason: null,
      source: a.source,
      recorded_by: a.source === "patient_declared" ? null : physicianId,
      recorded_at: minutesLater(firstSeen, 5),
      confirmed_by: a.confirmed ? physicianId : null,
      confirmed_at: a.confirmed ? minutesLater(firstSeen, 5) : null,
    });
  }
  if (p.refutedAllergy) {
    const ra = p.refutedAllergy;
    out.allergies.push({
      id: ctx.newId(),
      patient_id: patientId,
      practice_id: ctx.practiceId,
      allergen_code: ra.code ?? null,
      atc_code: ra.atc ?? null,
      allergen_text: ra.text,
      allergen_type: ra.type,
      reaction_code: ra.reactionCode ?? null,
      reaction_text: ra.reaction,
      severity: ra.severity,
      onset_date: ra.onset === null ? null : ctx.date(ra.onset),
      notes: ra.notes,
      status: "refuted",
      deactivated_by: physicianId,
      deactivated_at: ctx.instant(ra.at),
      deactivation_reason: ra.reason,
      source: "patient_declared",
      recorded_by: null,
      recorded_at: minutesLater(firstSeen, -20),
      confirmed_by: null,
      confirmed_at: null,
    });
  }
  for (const h of p.history) {
    const declared = h.declaredAt !== null;
    const at = declared ? ctx.instant(h.declaredAt!) : minutesLater(firstSeen, 10);
    out.history.push({
      id: ctx.newId(),
      patient_id: patientId,
      practice_id: ctx.practiceId,
      category: h.category,
      item_code: h.itemCode ?? null,
      icd10_code: h.icd10,
      description: h.description,
      onset_date: h.onset === null ? null : ctx.date(h.onset),
      resolved_date: h.resolved === null ? null : ctx.date(h.resolved),
      status: h.resolved !== null ? "resolved" : "active",
      source: declared ? "patient_declared" : "physician",
      origin_visit_id: h.originVisit !== undefined ? (visitIds[h.originVisit] ?? null) : null,
      recorded_by: declared ? null : physicianId,
      recorded_at: at,
      // Unconfirmed on purpose when declared: the "De la pacient" block.
      confirmed_by: declared ? null : physicianId,
      confirmed_at: declared ? null : at,
    });
  }
  for (const m of p.meds) {
    const stopped = m.to !== null && m.to <= 0;
    const at = ctx.instant({ day: m.from, time: "12:00" });
    out.medication.push({
      id: ctx.newId(),
      patient_id: patientId,
      practice_id: ctx.practiceId,
      cim_code: m.cim ?? null,
      free_text: m.name,
      dci: m.dci,
      dose: m.dose,
      frequency: m.freq,
      route: route(m.name),
      started_on: ctx.date(m.from),
      ended_on: m.to === null ? null : ctx.date(m.to),
      prescribed_externally: m.external ?? false,
      status: stopped ? "stopped" : "active",
      source: m.external ? "physician" : "prescription",
      recorded_by: physicianId,
      recorded_at: at,
      confirmed_by: physicianId,
      confirmed_at: at,
    });
  }
  for (const s of p.supplements) {
    out.supplements.push({
      id: ctx.newId(),
      patient_id: patientId,
      practice_id: ctx.practiceId,
      free_text: s.text,
      dose: s.dose,
      started_on: ctx.date(s.from),
      ended_on: s.to === null ? null : ctx.date(s.to),
      status: s.to !== null && s.to <= 0 ? "stopped" : "active",
      source: "patient_declared",
      recorded_by: null,
      recorded_at: ctx.instant(s.recordedAt),
    });
  }

  // --- lab results and their documents ---------------------------------------
  // Documents are metadata only: the files live once per blueprint version
  // under `filePrefix` (stable names: <patient key>-lab-<n>.pdf), shared by
  // every cabinet.
  p.labs.forEach((panel, n) => {
    const createdAt = ctx.instant({ day: panel.collected, time: "16:30" });
    let docId: string | null = null;
    if (panel.doc) {
      docId = ctx.newId();
      const path = labFilePath(ctx.filePrefix, p.key, n);
      out.labDocuments.push({
        id: docId,
        practice_id: ctx.practiceId,
        patient_id: patientId,
        physician_id: physicianId,
        file_name: panel.doc,
        content_type: "application/pdf",
        byte_size: 120_000 + n * 9_500,
        storage_path: path,
        kind: "lab_report",
        visit_id: null,
        source: "lab",
        sha256: sha(path),
        reviewed_by: physicianId,
        reviewed_at: createdAt,
        created_at: createdAt,
        updated_at: createdAt,
      });
    }
    for (const [name, value, unit, range] of panel.results) {
      out.labResults.push({
        id: ctx.newId(),
        practice_id: ctx.practiceId,
        patient_id: patientId,
        physician_id: physicianId,
        test_name: name,
        performed_by_lab: panel.lab,
        collected_at: ctx.date(panel.collected),
        value_text: value,
        unit: unit || null,
        reference_range: range || null,
        source: "manual",
        status: "confirmed",
        confirmed_at: createdAt,
        source_document_id: docId,
        created_at: createdAt,
        updated_at: createdAt,
      });
    }
  });

  // --- issued documents, the referral / letter, the certificate ---------------
  p.issued.forEach((d, n) => {
    const at = ctx.instant(d.at);
    const path = docFilePath(ctx.filePrefix, p.key, n);
    out.labDocuments.push({
      id: ctx.newId(),
      practice_id: ctx.practiceId,
      patient_id: patientId,
      physician_id: physicianId,
      file_name: d.name,
      content_type: "application/pdf",
      byte_size: 64_000 + n * 4_000,
      storage_path: path,
      kind: d.kind,
      visit_id: d.visit === null ? null : (visitIds[d.visit] ?? null),
      source: "practice",
      sha256: sha(path),
      reviewed_by: physicianId,
      reviewed_at: at,
      created_at: at,
      updated_at: at,
    });
  });
  if (p.referral && visitIds[p.referral.visit]) {
    const r = p.referral;
    const at = ctx.instant(r.at);
    out.referrals.push({
      id: ctx.newId(),
      visit_id: visitIds[r.visit],
      note_id: noteIds[r.visit],
      practice_id: ctx.practiceId,
      physician_id: physicianId,
      patient_id: patientId,
      recipient: r.recipient,
      body: r.body,
      status: "issued",
      kind: r.kind,
      is_cnas_form: false,
      diagnosis_codes: textArray(r.codes),
      target_specialty_code: r.targetSpecialty && ctx.hasSpecialty(r.targetSpecialty) ? r.targetSpecialty : null,
      target_provider: r.provider,
      question_asked: r.question,
      confirmed_by: physicianId,
      confirmed_at: at,
      issued_at: at,
      delivered_via: "printed",
      signer_parafa: parafa,
      created_at: at,
      updated_at: at,
    });
  }
  if (p.certificate && visitIds[p.certificate.visit]) {
    const c = p.certificate;
    const at = ctx.instant(c.at);
    const days = c.start !== null && c.end !== null ? c.end - c.start + 1 : null;
    out.certificates.push({
      id: ctx.newId(),
      visit_id: visitIds[c.visit],
      patient_id: patientId,
      practice_id: ctx.practiceId,
      physician_id: physicianId,
      kind: c.kind,
      series: c.series,
      number: c.number,
      icd10_code: c.icd10,
      start_date: c.start === null ? null : ctx.date(c.start),
      end_date: c.end === null ? null : ctx.date(c.end),
      days_count: days,
      benefit_code: c.kind === "sick_leave" ? "01" : null,
      free_text: c.text,
      status: "issued",
      confirmed_by: physicianId,
      confirmed_at: at,
      issued_at: at,
      signer_parafa: parafa,
      created_at: at,
      updated_at: at,
    });
  }
}
