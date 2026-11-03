import {
  AGENDA_COUNT,
  agendaPatients,
  DRAFT_VISITS,
  INTAKE_ANSWERS,
  PROPOSALS,
  TASKS, MESSAGE_THREADS, PATIENT_EVENTS, type DemoPatientEvent, type DemoThread,
  type AgendaPatient,
  type DemoProposal,
  type DemoTask,
  type DraftVisit,
} from "@/lib/demo/blueprint/activity";
import {
  availability,
  buildCalendar,
  VISIT_TYPES,
  type BlueprintAppointment,
  type PatientRef,
  type DemoVisitType,
  type VisitTypeKey,
} from "@/lib/demo/blueprint/calendar";
import { CARDIOLOGY_PROFILES } from "@/lib/demo/blueprint/cardiology";
import { CARDIOLOGY_PROFILES_2 } from "@/lib/demo/blueprint/cardiology-2";
import { CARDIOLOGY_PROFILES_3 } from "@/lib/demo/blueprint/cardiology-3";
import { CARDIOLOGY_PROFILES_4 } from "@/lib/demo/blueprint/cardiology-4";
import { bucharestNow, redater } from "@/lib/demo/blueprint/dates";
import { FAMILY_PROFILES } from "@/lib/demo/blueprint/family";
import { FAMILY_PROFILES_2 } from "@/lib/demo/blueprint/family-2";
import { FAMILY_PROFILES_3 } from "@/lib/demo/blueprint/family-3";
import { demoPhone, foreignDemoPhone } from "@/lib/demo/blueprint/identity";
import { prng } from "@/lib/demo/blueprint/prng";
import {
  DIRECT_ARRIVAL,
  SCENARIO_APPOINTMENTS,
  SCENARIO_DUPLICATES,
  SCENARIO_PATIENTS,
  SHARED_DOCUMENTED_PHONES,
  type ScenarioDuplicate,
  type ScenarioPatient,
} from "@/lib/demo/blueprint/scenarios";
import type {
  AuthoredProfile,
  BlueprintPatient,
  DemoAt,
  DemoPhysicianKey,
} from "@/lib/demo/blueprint/types";

// The demo cabinet blueprint (docs/plans/cabinet-demo.md §Step 5): pure,
// deterministic data. buildBlueprint(today) re-dates the authored stories to
// `today` and lays out the calendar around "now"; the same `today` always
// gives the same blueprint. src/lib/demo/seed.ts writes it.

export type { BlueprintAppointment, BlueprintPatient, DemoAt, DemoPhysicianKey, DraftVisit };

/** The authored stories, in blueprint order. */
export const DEMO_PROFILES: AuthoredProfile[] = [
  ...CARDIOLOGY_PROFILES,
  ...FAMILY_PROFILES,
  // Added later (index 20…49), after the first 20 so their phones and CNPs
  // stay put.
  ...CARDIOLOGY_PROFILES_2,
  ...CARDIOLOGY_PROFILES_3,
  ...FAMILY_PROFILES_2,
  ...FAMILY_PROFILES_3,
  // The AI-scribe cardiology patients (index 50…53).
  ...CARDIOLOGY_PROFILES_4,
];

/** Clinical note starter per physician (src/features/forms/starters). */
export const NOTE_STARTER: Record<DemoPhysicianKey, string> = {
  owner: "cardiology_clinical_note",
  doctor: "medicina_familie_clinical_note",
};

/** Every form the cabinet has installed, published, active. */
export const TEMPLATE_STARTERS = [
  "cardiology_clinical_note",
  "medicina_familie_clinical_note",
  "intake_generic",
  "consent_gdpr_contact",
  "consent_gdpr_health_data",
  "consent_audio_recording",
] as const;

/**
 * The AI-scribe consultations (docs/plans/scrib-audio-cardiologie.md): each
 * patient has an appointment TODAY with their physician; the script is what
 * the recorded consultation says (scripts/demo/consultations/).
 */
export const SCRIBE_CASES = [
  { patientKey: "c24", fullName: "Mihai Ionescu", physician: "owner", visitType: "cardio_consult", script: "scripts/demo/consultations/05-cardiologie-angina.md", title: "Cardiologie: prima consultație, angină pectorală de efort" },
  { patientKey: "c25", fullName: "Viorica Popa", physician: "owner", visitType: "cardio_control", script: "scripts/demo/consultations/06-cardiologie-fa.md", title: "Cardiologie: fibrilație atrială, pregătire pentru cardioversie" },
  { patientKey: "c26", fullName: "Constantin Dumitru", physician: "owner", visitType: "cardio_control", script: "scripts/demo/consultations/07-cardiologie-ic.md", title: "Cardiologie: insuficiență cardiacă decompensată, internare" },
  { patientKey: "c27", fullName: "Magdalena Stoica", physician: "owner", visitType: "cardio_consult", script: "scripts/demo/consultations/08-cardiologie-fa-noua.md", title: "Cardiologie: fibrilație atrială nou descoperită, începerea anticoagulării" },
] as const satisfies readonly {
  patientKey: string;
  fullName: string;
  physician: DemoPhysicianKey;
  visitType: VisitTypeKey;
  script: string;
  title: string;
}[];

/**
 * Seen today without a prepared recording: Dr. Ioana Marin's diabetic
 * patient (f01, questionnaire already submitted). The documentation shots of
 * "Începe consultația" open his chart (scripts/docs/ecrane/consultatia.ts),
 * and the doctor persona can try the scribe live with him.
 */
export const SEEN_TODAY = [
  { patientKey: "f01", physician: "doctor", visitType: "mf_chronic" },
] as const satisfies readonly { patientKey: string; physician: DemoPhysicianKey; visitType: VisitTypeKey }[];

/**
 * Telemedicina (#257): Dr. Ana Pop's Teleconsultații. Today's sits in the
 * slot whose call is open (src/lib/demo/teleconsult.ts keeps it there);
 * one is booked ahead, one was held yesterday (its journal in the Fișă).
 */
export const DEMO_TELECONSULTS = {
  today: { patientKey: "c01", physician: "owner", visitType: "cardio_tele" },
  upcoming: { patientKey: "c02", physician: "owner", visitType: "cardio_tele" },
  held: { patientKey: "c03", physician: "owner", visitType: "cardio_tele" },
} as const satisfies Record<string, { patientKey: string; physician: DemoPhysicianKey; visitType: VisitTypeKey }>;

export const teleRef = (patientKey: string) => `tele:${patientKey}`;

export type BlueprintAgendaPatient = Omit<AgendaPatient, "dob"> & { dob: number };

/** A scenario patient (#19), re-dated: `dob` a day offset, null when not asked yet. */
export type BlueprintScenarioPatient = Omit<ScenarioPatient, "dob"> & { index: number; dob: number | null };

export type { DemoProposal };

export type Blueprint = {
  todayDate: string;
  nowMinute: number;
  previousWorkday: number;
  patients: BlueprintPatient[];
  agenda: BlueprintAgendaPatient[];
  /** Scenario patients (#19): identity only, after the documented ones. */
  scenarios: BlueprintScenarioPatient[];
  /** Posibil duplicat pairs between scenario patients. */
  duplicates: ScenarioDuplicate[];
  visitTypes: DemoVisitType[];
  availability: ReturnType<typeof availability>;
  appointments: BlueprintAppointment[];
  /** Past consultation i of patient `key` sits on appointment `visit:key:i`. */
  drafts: DraftVisit[];
  tasks: DemoTask[];
  proposals: DemoProposal[];
  /** Mesaje threads with the Recepție (#90). */
  messages: DemoThread[];
  /** Patients' own bookings, moves, cancellations and forms (#180). */
  patientEvents: DemoPatientEvent[];
  intake: typeof INTAKE_ANSWERS;
};

export const visitRef = (patientKey: string, i: number) => `visit:${patientKey}:${i}`;
export const draftRef = (patientKey: string) => `draft:${patientKey}`;

function redatePatient(p: AuthoredProfile, index: number, r: ReturnType<typeof redater>): BlueprintPatient {
  const t = r.text;
  return {
    ...p,
    index,
    dob: r.day(p.dob),
    insurance: {
      house: p.insurance.house,
      category: p.insurance.category,
      validFrom: r.day(p.insurance.validFrom),
      validTo: r.dayOrNull(p.insurance.validTo),
      exemption: p.insurance.exemption ?? null,
    },
    pastInsurance: p.pastInsurance
      ? {
          house: p.pastInsurance.house,
          category: p.pastInsurance.category,
          from: r.day(p.pastInsurance.from),
          to: r.day(p.pastInsurance.to),
          exemption: p.pastInsurance.exemption ?? null,
          verifiedAt: r.at(p.pastInsurance.verifiedAt),
        }
      : null,
    allergies: p.allergies.map((a) => ({ ...a, notes: t(a.notes), onset: r.dayOrNull(a.onset) })),
    refutedAllergy: p.refutedAllergy
      ? { ...p.refutedAllergy, reason: t(p.refutedAllergy.reason), notes: t(p.refutedAllergy.notes), onset: r.dayOrNull(p.refutedAllergy.onset), at: r.at(p.refutedAllergy.at) }
      : null,
    history: p.history.map((h) => ({
      ...h,
      description: t(h.description),
      onset: r.dayOrNull(h.onset),
      resolved: r.dayOrNull(h.resolved),
      declaredAt: h.declaredAt ? r.at(h.declaredAt) : null,
    })),
    meds: p.meds.map((m) => ({ ...m, from: r.day(m.from), to: r.dayOrNull(m.to) })),
    supplements: p.supplements.map((s) => ({ ...s, from: r.day(s.from), to: r.dayOrNull(s.to), recordedAt: r.at(s.recordedAt) })),
    visits: p.visits.map((v) => ({
      ...v,
      reason: t(v.reason),
      note: Object.fromEntries(
        Object.entries(v.note).map(([k, val]) => [k, typeof val === "string" ? t(val) : val]),
      ) as typeof v.note,
      at: r.at(v.date),
      durationMin: v.durationMin ?? (p.physician === "owner" ? 30 : 20),
      rxKind: v.rxKind ?? "compensated",
    })),
    labs: p.labs.map((l) => ({ collected: r.day(l.collected), lab: l.lab, doc: l.doc ? t(l.doc) : null, results: l.results })),
    issued: p.issued.map((d) => ({ name: t(d.name), at: r.at(d.at), visit: d.visit ?? null, kind: d.kind ?? "issued_document" })),
    referral: p.referral ? { ...p.referral, body: t(p.referral.body), at: r.at(p.referral.at) } : null,
    certificate: p.certificate
      ? {
          ...p.certificate,
          text: t(p.certificate.text),
          at: r.at(p.certificate.at),
          start: r.dayOrNull(p.certificate.start),
          end: r.dayOrNull(p.certificate.end),
        }
      : null,
    summary: p.summary ? { text: t(p.summary.text), at: r.at(p.summary.at) } : null,
  };
}

/** Visit type of a past consultation (drives the appointment and invoice). */
function pastVisitType(p: BlueprintPatient, i: number): VisitTypeKey {
  if (p.physician === "owner") return i === 0 ? "cardio_consult" : "cardio_control";
  const v = p.visits[i];
  if (v.diagnoses.some((d) => d.code === "Z00.1")) return "mf_vaccine";
  return v.note.cronice ? "mf_chronic" : "mf_consult";
}

export function buildBlueprint(today: Date): Blueprint {
  const now = bucharestNow(today);
  const r = redater(now.date);
  const patients = DEMO_PROFILES.map((p, i) => redatePatient(p, i, r));
  const byKey = new Map(patients.map((p) => [p.key, p]));

  // Agenda patients: fixed names, birth dates re-dated like everything else
  // and nudged so no two patients of the cabinet share one (the CNP scheme
  // relies on it — identity.ts).
  const taken = new Set(patients.map((p) => `${p.firstName} ${p.familyName}`));
  const dobs = new Set(patients.map((p) => p.dob));
  const agenda = agendaPatients(prng("demo-agenda-v1"), patients.length, taken).map((a) => {
    let dob = r.day(a.dob);
    while (dobs.has(dob)) dob += 1;
    dobs.add(dob);
    return { ...a, dob };
  });

  // Scenario patients: after the documented and agenda ones, so those keep
  // their phones and CNPs. A birth date taken by a documented patient moves
  // a day, together for twins (one CNP scheme, see identity.ts).
  const scenarioDob = new Map<string, number>();
  const scenarios: BlueprintScenarioPatient[] = SCENARIO_PATIENTS.map((s, i) => {
    let dob: number | null = null;
    if (s.dob !== null) {
      if (!scenarioDob.has(s.dob)) {
        let d = r.day(s.dob);
        while (dobs.has(d)) d += 1;
        dobs.add(d);
        scenarioDob.set(s.dob, d);
      }
      dob = scenarioDob.get(s.dob)!;
    }
    return { ...s, index: patients.length + agenda.length + i, dob };
  });
  const refOf = (key: string): PatientRef =>
    scenarios.some((s) => s.key === key) ? { kind: "scenario", key } : { kind: "profile", key };

  const seenToday = [...SCRIBE_CASES, ...SEEN_TODAY];
  const todayKeys = new Set<string>(seenToday.map((s) => s.patientKey));
  const pastVisits = patients.flatMap((p) =>
    p.visits.map((v, i) => ({
      ref: visitRef(p.key, i),
      physician: p.physician,
      patientKey: p.key,
      at: v.at,
      visitType: pastVisitType(p, i),
    })),
  );
  const fixedFuture = new Set(["f05", "f06"]);
  const draftKeys = new Set(DRAFT_VISITS.map((d) => d.patientKey));

  // Every patient of the physician can fill the calendar: the documented ones
  // and the calendar-only (agenda) ones, if any are left. Not the patients
  // seen today: a scribe patient's story is today's consultation (a first
  // visit, a hospital admission), so no other appointment around it.
  const fillPool = (physician: DemoPhysicianKey): PatientRef[] => [
    ...patients
      .filter((p) => p.physician === physician && !todayKeys.has(p.key))
      .map((p): PatientRef => ({ kind: "profile", key: p.key })),
    ...agenda.filter((a) => a.physician === physician).map((a): PatientRef => ({ kind: "agenda", index: a.index })),
  ];

  const calendar = buildCalendar({
    todayDate: now.date,
    nowMinute: now.minute,
    rng: prng(`demo-calendar:${now.date}`),
    pastVisits,
    scribe: seenToday.map((s) => ({ patientKey: s.patientKey, physician: s.physician, visitType: s.visitType })),
    teleconsultNow: DEMO_TELECONSULTS.today,
    previousDay: [
      { ref: draftRef("f06"), patientKey: "f06", physician: "owner", visitType: "cardio_consult", from: "11:00" },
      { ref: teleRef(DEMO_TELECONSULTS.held.patientKey), ...DEMO_TELECONSULTS.held, from: "15:00" },
      { ref: draftRef("f03"), patientKey: "f03", physician: "doctor", visitType: "mf_chronic", from: "09:00" },
    ],
    upcoming: [
      // After yesterday's cardiology consult (draft_ready): the stress test.
      { ref: "upcoming:f06", patientKey: "f06", physician: "owner", visitType: "cardio_stress", minDay: 1, from: "10:00", status: "confirmed" },
      // Control at the end of the sick leave.
      { ref: "upcoming:f05", patientKey: "f05", physician: "doctor", visitType: "mf_consult", minDay: 1, from: "08:00", status: "confirmed" },
      // A Teleconsultație booked from the portal.
      { ref: teleRef(DEMO_TELECONSULTS.upcoming.patientKey), ...DEMO_TELECONSULTS.upcoming, minDay: 1, from: "14:00", status: "confirmed" },
    ],
    documented: patients
      .filter((p) => !todayKeys.has(p.key) && !fixedFuture.has(p.key) && !draftKeys.has(p.key))
      .map((p) => ({ patientKey: p.key, physician: p.physician, visitType: p.physician === "owner" ? "cardio_control" : "mf_chronic" })),
    fill: {
      owner: fillPool("owner"),
      doctor: fillPool("doctor"),
    },
    scenarioUpcoming: SCENARIO_APPOINTMENTS.map((s) => ({ ...s, patient: refOf(s.patientKey) })),
    direct: { ...DIRECT_ARRIVAL, patient: refOf(DIRECT_ARRIVAL.patientKey) },
  });

  for (const d of DRAFT_VISITS) {
    if (!byKey.has(d.patientKey)) throw new Error(`draft for unknown patient ${d.patientKey}`);
  }
  for (const t of MESSAGE_THREADS) {
    if (!byKey.has(t.patientKey)) throw new Error(`messages for unknown patient ${t.patientKey}`);
  }

  return {
    todayDate: now.date,
    nowMinute: now.minute,
    previousWorkday: calendar.previousWorkday,
    patients,
    agenda,
    scenarios,
    duplicates: SCENARIO_DUPLICATES,
    visitTypes: VISIT_TYPES,
    availability: availability(),
    appointments: calendar.appointments,
    drafts: DRAFT_VISITS.map((d) => ({ ...d, appointmentRef: draftRef(d.patientKey) })),
    tasks: TASKS,
    patientEvents: PATIENT_EVENTS,
    proposals: PROPOSALS,
    messages: MESSAGE_THREADS,
    intake: INTAKE_ANSWERS,
  };
}

/**
 * Every patient's phone in a cabinet's identity slot, by key (agenda: "a<i>").
 * Null: «Fără telefon». A shared phone is the other patient's own number.
 */
export function patientPhones(b: Blueprint, slot: number): Map<string, string | null> {
  const own = new Map<string, string>();
  for (const p of b.patients) own.set(p.key, demoPhone(slot, p.index));
  for (const a of b.agenda) own.set(`a${a.index}`, demoPhone(slot, a.index));
  for (const s of b.scenarios) if (s.phone.kind === "own") own.set(s.key, demoPhone(slot, s.index));
  const phones = new Map<string, string | null>(own);
  for (const [key, withKey] of Object.entries(SHARED_DOCUMENTED_PHONES)) phones.set(key, own.get(withKey)!);
  for (const s of b.scenarios) {
    if (s.phone.kind === "shared") phones.set(s.key, own.get(s.phone.with)!);
    if (s.phone.kind === "none") phones.set(s.key, null);
    if (s.phone.kind === "foreign") phones.set(s.key, foreignDemoPhone(slot));
  }
  return phones;
}

/** The number the Recepția AI heard (a proposal with newPhone): nobody's yet. */
export function newCallerPhone(b: Blueprint, slot: number): string {
  return demoPhone(slot, b.patients.length + b.agenda.length + b.scenarios.length);
}

/** Every ICD-10 code the blueprint uses (tests: all must be in DEMO_ICD10). */
export function blueprintIcd10Codes(b: Blueprint): string[] {
  const codes = new Set<string>();
  for (const p of b.patients) {
    for (const v of p.visits) for (const d of v.diagnoses) codes.add(d.code);
    for (const h of p.history) if (h.icd10) codes.add(h.icd10);
    for (const c of p.referral?.codes ?? []) codes.add(c);
    if (p.certificate) codes.add(p.certificate.icd10);
  }
  return [...codes].sort();
}

export const AGENDA_TOTAL = AGENDA_COUNT.owner + AGENDA_COUNT.doctor;
