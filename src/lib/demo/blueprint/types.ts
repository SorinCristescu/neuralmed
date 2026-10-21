// Demo blueprint types (docs/plans/cabinet-demo.md §Step 5).
//
// Two layers:
//   1. AUTHORED profiles (cardiology.ts, family.ts): one clinical story per
//      patient, written with calendar dates "as of" AUTHORED_MONDAY, the way a
//      clinician reads a chart. Wall-clock times, Europe/Bucharest, no offset.
//   2. The BLUEPRINT (index.ts → buildBlueprint(today)): the same stories
//      re-dated to today. Every moment is a DemoAt — a day offset from today
//      plus a wall-clock time — and every date a day offset. Pure data; the
//      writer (../seed.ts) turns offsets into instants.

import type { DemoPersonaKey } from "@/lib/demo/personas";

/** The two physicians of every demo cabinet. */
export type DemoPhysicianKey = Extract<DemoPersonaKey, "owner" | "doctor">;

/**
 * Which answer the CNAS simulator gives for the patient's CNP: it reads the
 * LAST digit — even → insured, odd → not insured, 0 → SOAP fault.
 */
export type CnasClass = "insured" | "uninsured" | "error";

export type HistoryCategory =
  | "family"
  | "personal_pathological"
  | "personal_physiological"
  | "surgical"
  | "risk_factor"
  | "immunisation";

export type AllergenType = "medication" | "substance" | "food" | "environmental" | "other";
export type Severity = "mild" | "moderate" | "severe" | "anaphylaxis";

export type RxLine = {
  name: string;
  dci: string;
  dose: string;
  freq: string;
  days: number;
};

/** Clinical content of one confirmed consultation, template-neutral. */
export type VisitNote = {
  /** motivul_prezentarii */
  motiv: string;
  /** cardiology: istoric_cardiovascular · family: istoricul_bolii_actuale */
  istoric?: string;
  /** cardiology: sufluri · family: examen_pe_aparate */
  examen?: string;
  /** family: investigatii_efectuate */
  investigatii?: string;
  /** family: investigatii_recomandate */
  investigatiiRecomandate?: string;
  /** cardiology: recomandari · family: plan_terapeutic */
  plan: string;
  /** family: urmarire */
  urmarire?: string;
  /** family: vaccinari */
  vaccinari?: string;
  /** family: boli_cronice_in_evidenta */
  cronice?: string;
  /** family: screening_preventiv (option values of the template) */
  screening?: string[];
  /** family: context_social_functional */
  context?: string;
  /** cardiology: ritm (option value); defaults to "sinusal" */
  ritm?: "sinusal" | "fibrilatie_atriala" | "flutter_atrial" | "alt_ritm";
  /** cardiology: semne_de_alarma */
  alarma?: boolean;
};

export type Vitals = {
  sys: number;
  dia: number;
  hr: number;
  weight: number;
  height: number;
  spo2: number;
  temp: number;
  glycemia?: number;
};

export type Diagnosis = {
  code: string;
  rank: "principal" | "secondary";
  certainty: "confirmed" | "suspected";
};

export type AuthoredVisit = {
  /** "YYYY-MM-DDTHH:MM", Bucharest wall clock. */
  date: string;
  reason: string;
  note: VisitNote;
  vitals: Vitals;
  diagnoses: Diagnosis[];
  rx: RxLine[];
  /** Compensated (CNAS) or simple prescription. Default compensated. */
  rxKind?: "simple" | "compensated";
  /** data_control = visit day + this many days. */
  controlInDays?: number;
  /** Minutes; default 30. */
  durationMin?: number;
};

export type AuthoredProfile = {
  /** Stable key, also the blueprint order: c01…c10, f01…f10. */
  key: string;
  physician: DemoPhysicianKey;
  firstName: string;
  familyName: string;
  sex: "M" | "F";
  /** "YYYY-MM-DD", authored as of AUTHORED_MONDAY. */
  dob: string;
  cnas: CnasClass;
  idDoc: string;
  address: string;
  city: string;
  county: string;
  postcode: string;
  familyDoctor: string;
  internalCode: string;
  /** For a child: the parent who is the contact (phone/e-mail are theirs). */
  guardian?: { name: string; relation: string };
  /** cardiology note: factori_de_risc option values. */
  riskFactors?: string[];
  insurance: {
    house: string;
    category: string;
    validFrom: string;
    validTo?: string;
    exemption?: string;
  };
  pastInsurance?: {
    house: string;
    category: string;
    from: string;
    to: string;
    exemption?: string;
    verifiedAt: string;
  };
  allergies: {
    text: string;
    type: AllergenType;
    code?: string;
    atc?: string;
    reactionCode?: string;
    reaction: string;
    severity: Severity;
    onset: string | null;
    source: "physician" | "patient_declared";
    confirmed: boolean;
    notes: string;
  }[];
  refutedAllergy?: {
    text: string;
    type: AllergenType;
    code?: string;
    atc?: string;
    reaction: string;
    reactionCode?: string;
    severity: Severity;
    onset: string | null;
    notes: string;
    reason: string;
    at: string;
  };
  history: {
    category: HistoryCategory;
    description: string;
    icd10: string | null;
    onset: string | null;
    itemCode?: string;
    /** Index into visits: the consultation where it was diagnosed. */
    originVisit?: number;
    resolved?: string;
    /** Declared by the patient, not yet confirmed ("De la pacient"). */
    declaredAt?: string;
  }[];
  meds: {
    name: string;
    dci: string;
    dose: string;
    freq: string;
    from: string;
    to?: string;
    cim?: string;
    external?: boolean;
  }[];
  supplements: { text: string; dose: string; from: string; to?: string; recordedAt: string }[];
  visits: AuthoredVisit[];
  /** One panel per collection date; `doc` set → also a lab_report document. */
  labs: {
    collected: string;
    lab: string;
    doc?: string;
    results: [name: string, value: string, unit: string, range: string][];
  }[];
  /**
   * Documente tab; `visit` indexes visits. kind defaults to issued_document;
   * an external letter or an imaging report has no visit of ours.
   */
  issued: { name: string; at: string; visit?: number; kind?: "issued_document" | "external_letter" | "imaging" }[];
  referral?: {
    visit: number;
    kind: "specialist" | "paraclinical" | "medical_letter";
    recipient: string;
    body: string;
    codes: string[];
    provider: string;
    question: string;
    targetSpecialty?: string;
    at: string;
  };
  certificate?: {
    visit: number;
    kind: "attestation" | "fitness_work" | "fitness_sport" | "sick_leave" | "school_absence";
    series: string;
    number: string;
    icd10: string;
    text: string;
    at: string;
    /** sick leave: first and last day. */
    start?: string;
    end?: string;
  };
  /** Portal-facing summary of the LAST visit. */
  summary?: { text: string; at: string };
};

// ---------------------------------------------------------------------------
// The blueprint: everything relative to today
// ---------------------------------------------------------------------------

/** A moment: `day` days from today (negative = past), wall-clock `time`. */
export type DemoAt = { day: number; time: string };

/** A profile with every date and moment re-expressed relative to today. */
export type BlueprintPatient = Omit<
  AuthoredProfile,
  | "dob"
  | "insurance"
  | "pastInsurance"
  | "allergies"
  | "refutedAllergy"
  | "history"
  | "meds"
  | "supplements"
  | "visits"
  | "labs"
  | "issued"
  | "referral"
  | "certificate"
  | "summary"
> & {
  /** Index 0…49 — drives the phone and the CNP serial. */
  index: number;
  dob: number;
  insurance: { house: string; category: string; validFrom: number; validTo: number | null; exemption: string | null };
  pastInsurance: {
    house: string;
    category: string;
    from: number;
    to: number;
    exemption: string | null;
    verifiedAt: DemoAt;
  } | null;
  allergies: (Omit<AuthoredProfile["allergies"][number], "onset"> & { onset: number | null })[];
  refutedAllergy:
    | (Omit<NonNullable<AuthoredProfile["refutedAllergy"]>, "onset" | "at"> & { onset: number | null; at: DemoAt })
    | null;
  history: (Omit<AuthoredProfile["history"][number], "onset" | "resolved" | "declaredAt"> & {
    onset: number | null;
    resolved: number | null;
    declaredAt: DemoAt | null;
  })[];
  meds: (Omit<AuthoredProfile["meds"][number], "from" | "to"> & { from: number; to: number | null })[];
  supplements: { text: string; dose: string; from: number; to: number | null; recordedAt: DemoAt }[];
  visits: (Omit<AuthoredVisit, "date"> & { at: DemoAt; durationMin: number; rxKind: "simple" | "compensated" })[];
  labs: { collected: number; lab: string; doc: string | null; results: [string, string, string, string][] }[];
  issued: { name: string; at: DemoAt; visit: number | null; kind: "issued_document" | "external_letter" | "imaging" }[];
  referral: (Omit<NonNullable<AuthoredProfile["referral"]>, "at"> & { at: DemoAt }) | null;
  certificate:
    | (Omit<NonNullable<AuthoredProfile["certificate"]>, "at" | "start" | "end"> & {
        at: DemoAt;
        start: number | null;
        end: number | null;
      })
    | null;
  summary: { text: string; at: DemoAt } | null;
};
