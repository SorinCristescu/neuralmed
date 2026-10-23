import type { VisitTypeKey } from "@/lib/demo/blueprint/calendar";
import type { CnasClass, DemoAt, DemoPhysicianKey } from "@/lib/demo/blueprint/types";
import type { DemoPersonaKey } from "@/lib/demo/personas";

// Scenario patients (#19): short identities, no clinical story, each one there
// so a visitor sees a feature of the new patient ↔ appointment schema without
// building it. docs/demo-script.md says where each one shows.
//
// Like the documented patients, their phone and CNP come from the cabinet's
// identity slot (identity.ts), so two live demo cabinets never share them.

/** Whose phone number a patient carries. */
export type PhonePlan =
  | { kind: "own" }
  /** The number of another patient (a parent, the record it duplicates). */
  | { kind: "shared"; with: string }
  /** «Fără telefon»: the Fișă warns that no message can reach them. */
  | { kind: "none" }
  /** A number outside Romania (identity.ts foreignDemoPhone). */
  | { kind: "foreign" };

export type ScenarioPatient = {
  /** s01…, the blueprint order after the documented patients. */
  key: string;
  physician: DemoPhysicianKey;
  firstName: string;
  familyName: string;
  sex: "M" | "F";
  /** Authored "YYYY-MM-DD" (re-dated like the stories); null: not asked yet. */
  dob: string | null;
  cnas: CnasClass;
  /** false: booked by phone, the CNP is not known yet. */
  hasCnp: boolean;
  phone: PhonePlan;
  hasEmail: boolean;
  /** The Aparținător of a minor: their phone is the patient's phone. */
  guardian: { name: string; relation: "mamă" | "tată" | "tutore" } | null;
  /** Contact and health-data consents, signed at the desk on registration. */
  consents: boolean;
  /** Days before today the patient was registered. */
  registeredDaysAgo: number;
  /** What a visitor sees with it, for the tests and docs. */
  shows: string;
};

const ZAHARIA = { name: "Raluca Zaharia", relation: "mamă" } as const;
const LUNGU = { name: "Mihai Lungu", relation: "tată" } as const;

export const SCENARIO_PATIENTS: ScenarioPatient[] = [
  {
    key: "s01",
    physician: "doctor",
    firstName: "Raluca",
    familyName: "Zaharia",
    sex: "F",
    dob: "1988-04-12",
    cnas: "insured",
    hasCnp: true,
    phone: { kind: "own" },
    hasEmail: true,
    guardian: null,
    consents: true,
    registeredDaysAgo: 40,
    shows: "familie pe un telefon: mama",
  },
  {
    key: "s02",
    physician: "doctor",
    firstName: "Tudor",
    familyName: "Zaharia",
    sex: "M",
    dob: "2019-09-03",
    cnas: "insured",
    hasCnp: true,
    phone: { kind: "shared", with: "s01" },
    hasEmail: false,
    guardian: ZAHARIA,
    consents: true,
    registeredDaysAgo: 40,
    shows: "familie pe un telefon: al doilea copil",
  },
  {
    key: "s03",
    physician: "doctor",
    firstName: "Vasile",
    familyName: "Ardelean",
    sex: "M",
    dob: "1943-02-27",
    cnas: "insured",
    hasCnp: true,
    phone: { kind: "none" },
    hasEmail: false,
    guardian: null,
    consents: true,
    registeredDaysAgo: 12,
    shows: "pacient fără telefon",
  },
  {
    key: "s04",
    physician: "owner",
    firstName: "Andrei",
    familyName: "Munteanu",
    sex: "M",
    dob: "1991-11-08",
    cnas: "uninsured",
    hasCnp: true,
    phone: { kind: "foreign" },
    hasEmail: true,
    guardian: null,
    consents: true,
    registeredDaysAgo: 9,
    shows: "număr străin",
  },
  {
    key: "s05",
    physician: "owner",
    firstName: "Maria",
    familyName: "Popescu",
    sex: "F",
    dob: "1972-06-19",
    cnas: "insured",
    hasCnp: true,
    phone: { kind: "own" },
    hasEmail: true,
    guardian: null,
    consents: true,
    registeredDaysAgo: 120,
    shows: "posibil duplicat deschis: fișa completă",
  },
  {
    // The same woman, booked by the Recepția AI with the names the other way
    // round: no CNP, no birth date yet.
    key: "s06",
    physician: "owner",
    firstName: "Popescu",
    familyName: "Maria",
    sex: "F",
    dob: null,
    cnas: "insured",
    hasCnp: false,
    phone: { kind: "shared", with: "s05" },
    hasEmail: false,
    guardian: null,
    consents: false,
    registeredDaysAgo: 2,
    shows: "posibil duplicat deschis: programată la telefon",
  },
  {
    key: "s07",
    physician: "doctor",
    firstName: "Iulian",
    familyName: "Lungu",
    sex: "M",
    dob: "2017-05-30",
    cnas: "insured",
    hasCnp: true,
    phone: { kind: "own" },
    hasEmail: false,
    guardian: LUNGU,
    consents: true,
    registeredDaysAgo: 60,
    shows: "gemeni pe același telefon: perechea respinsă",
  },
  {
    key: "s08",
    physician: "doctor",
    firstName: "Iuliana",
    familyName: "Lungu",
    sex: "F",
    dob: "2017-05-30",
    cnas: "insured",
    hasCnp: true,
    phone: { kind: "shared", with: "s07" },
    hasEmail: false,
    guardian: LUNGU,
    consents: true,
    registeredDaysAgo: 60,
    shows: "gemeni pe același telefon: perechea respinsă",
  },
  {
    // Walked in today: registered at the desk, no consents yet, the forms
    // half done on the reception tablet.
    key: "s09",
    physician: "doctor",
    firstName: "Irina",
    familyName: "Cozma",
    sex: "F",
    dob: "1996-08-14",
    cnas: "insured",
    hasCnp: true,
    phone: { kind: "own" },
    hasEmail: true,
    guardian: null,
    consents: false,
    registeredDaysAgo: 0,
    shows: "Pacient sosit azi, formulare în curs",
  },
];

/** A documented patient who lives in a scenario family: Ilinca, Raluca's daughter. */
export const SHARED_DOCUMENTED_PHONES: Record<string, string> = { f22: "s01" };

/** Posibil duplicat pairs as the system flagged them (tier2.patient_duplicates). */
export type ScenarioDuplicate = {
  a: string;
  b: string;
  reason: "same-phone" | "same-name-dob";
  status: "open" | "rejected";
  /** Who rejected the pair; null while open. */
  resolvedBy: DemoPersonaKey | null;
  flaggedAt: DemoAt;
  resolvedAt: DemoAt | null;
};

export const SCENARIO_DUPLICATES: ScenarioDuplicate[] = [
  {
    a: "s05",
    b: "s06",
    reason: "same-phone",
    status: "open",
    resolvedBy: null,
    flaggedAt: { day: -2, time: "11:42" },
    resolvedAt: null,
  },
  {
    a: "s07",
    b: "s08",
    reason: "same-phone",
    status: "rejected",
    resolvedBy: "reception",
    flaggedAt: { day: -60, time: "09:15" },
    resolvedAt: { day: -60, time: "09:18" },
  },
];

/** Scenario appointments, placed by the calendar after the fixed ones. */
export type ScenarioAppointment = {
  patientKey: string;
  physician: DemoPhysicianKey;
  visitType: VisitTypeKey;
  channel: "staff" | "phone_ai" | "portal";
  /** Earliest working day ≥ this, from this time. */
  minDay: number;
  from: string;
};

export const SCENARIO_APPOINTMENTS: ScenarioAppointment[] = [
  // The family, one after the other on the same morning, each on their Fișă.
  { patientKey: "s01", physician: "doctor", visitType: "mf_consult", channel: "phone_ai", minDay: 1, from: "09:00" },
  { patientKey: "s02", physician: "doctor", visitType: "mf_vaccine", channel: "phone_ai", minDay: 1, from: "09:00" },
  { patientKey: "f22", physician: "doctor", visitType: "mf_consult", channel: "phone_ai", minDay: 1, from: "09:00" },
  { patientKey: "s03", physician: "doctor", visitType: "mf_chronic", channel: "staff", minDay: 2, from: "10:00" },
  { patientKey: "s04", physician: "owner", visitType: "cardio_consult", channel: "portal", minDay: 3, from: "12:00" },
  { patientKey: "s06", physician: "owner", visitType: "cardio_consult", channel: "phone_ai", minDay: 2, from: "08:30" },
];

/** The walk-in of today («Pacient sosit»): channel 'direct', as close to now as free. */
export const DIRECT_ARRIVAL = { patientKey: "s09", physician: "doctor", visitType: "mf_consult" } as const satisfies {
  patientKey: string;
  physician: DemoPhysicianKey;
  visitType: VisitTypeKey;
};
