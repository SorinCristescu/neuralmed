// What accepting a patient's proposed identity / insurance change writes
// (docs/plans/formulare-pacient-e2e.md, Pas 4). Before, «Acceptă» only marked
// the proposal and someone retyped the values into the record. Since spec
// #1 (D12) a Propunere de modificare applies whole: name, CNP, birth date,
// phone and email included, and the reviewer sees old → new first
// (proposalDiff).
//
// Same rules as the record's own editing: only the values the record allows
// (sex, document type), bounded lengths, real dates. A value that fails is
// reported, and NOTHING of that proposal is applied, so a half-applied
// identity never exists. Client-safe and pure: the server applies the result.

import { cnpFacts, isValidCnp } from "@/lib/cnp";
import { toE164 } from "@/lib/phone";

export type IdentityChanges = Partial<{
  firstName: string;
  familyName: string;
  cnp: string;
  dateOfBirth: string;
  phone: string;
  email: string;
  sex: string;
  citizenship: string;
  idDocType: string;
  idDocNumber: string;
  addressLine: string;
  addressCity: string;
  addressCounty: string;
}>;

export type InsuranceChanges = Partial<{
  insured: boolean;
  houseCode: string;
  category: string;
  exemptionBasis: string;
  validFrom: string;
  validTo: string;
}>;

export type ProposalChanges = {
  identity: IdentityChanges;
  familyDoctor?: string;
  insurance?: InsuranceChanges;
  problems: string[];
};

const SEX = new Set(["M", "F", "unspecified"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOC = new Set(["CI", "passport", "other"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** A real calendar day written YYYY-MM-DD. */
function realDay(v: string): boolean {
  return DAY.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
}

// Every key a Datele de identitate proposal may carry. Anything else is shown
// as a problem rather than accepted with nothing applied (D11: nothing is
// lost or overwritten in silence).
const KNOWN_KEYS = new Set([
  "source", "firstName", "familyName", "cnp", "dateOfBirth", "phone", "email", "sex", "citizenship",
  "idDocType", "idDocNumber", "address", "addressLine", "addressCity", "addressCounty", "familyDoctor", "insurance",
]);

export function proposalChanges(payload: Record<string, unknown>, today: Date = new Date()): ProposalChanges {
  const problems: string[] = [];
  const unknown = Object.keys(payload).filter((k) => !KNOWN_KEYS.has(k));
  if (unknown.length > 0) problems.push(`Câmpuri pe care fișa nu le are: ${unknown.join(", ")}.`);
  const identity: IdentityChanges = {};
  const bounded = (key: keyof IdentityChanges, label: string, max: number) => {
    const v = text(payload[key]);
    if (!v) return;
    if (v.length > max) problems.push(`${label}: cel mult ${max} de caractere.`);
    else identity[key] = v;
  };

  bounded("firstName", "Prenume", 80);
  bounded("familyName", "Nume", 80);
  const cnp = text(payload.cnp).replace(/\s/g, "");
  const facts = cnp ? cnpFacts(cnp, today) : null;
  if (cnp) {
    if (isValidCnp(cnp)) identity.cnp = cnp;
    else problems.push("CNP: invalid.");
  }
  const born = text(payload.dateOfBirth);
  if (born) {
    if (!realDay(born) || born > today.toISOString().slice(0, 10)) problems.push("Data nașterii: dată invalidă.");
    else if (facts && facts.dateOfBirth !== born) problems.push("Data nașterii nu se potrivește cu CNP-ul.");
    else identity.dateOfBirth = born;
  } else if (facts) {
    // The CNP says the birth date (D5).
    identity.dateOfBirth = facts.dateOfBirth;
  }
  const phone = text(payload.phone);
  if (phone) {
    const e164 = toE164(phone);
    if (e164) identity.phone = e164;
    else problems.push("Telefon: număr invalid.");
  }
  const email = text(payload.email).toLowerCase();
  if (email) {
    if (EMAIL.test(email) && email.length <= 254) identity.email = email;
    else problems.push("Email: adresă invalidă.");
  }

  const sex = text(payload.sex);
  if (sex) {
    if (SEX.has(sex)) identity.sex = sex;
    else problems.push("Sex: valoare necunoscută.");
  } else if (facts?.sex) {
    // The CNP also says the sex.
    identity.sex = facts.sex;
  }
  const doc = text(payload.idDocType);
  if (doc) {
    if (DOC.has(doc)) identity.idDocType = doc;
    else problems.push("Tip act: valoare necunoscută.");
  }
  bounded("citizenship", "Cetățenie", 80);
  bounded("idDocNumber", "Serie și număr act", 40);
  bounded("addressLine", "Adresă", 200);
  bounded("addressCity", "Localitate", 120);
  bounded("addressCounty", "Județ", 80);
  // The older single «Adresă» answer fills the street line when nothing finer came.
  const legacyAddress = text(payload.address);
  if (legacyAddress && !identity.addressLine) {
    if (legacyAddress.length > 200) problems.push("Adresă: cel mult 200 de caractere.");
    else identity.addressLine = legacyAddress;
  }

  const familyDoctor = text(payload.familyDoctor) || undefined;
  if (familyDoctor && familyDoctor.length > 160) problems.push("Medic de familie: cel mult 160 de caractere.");

  let insurance: InsuranceChanges | undefined;
  const ins = payload.insurance;
  if (ins && typeof ins === "object") {
    const raw = ins as Record<string, unknown>;
    insurance = {};
    const insured = text(raw.insured).toLowerCase();
    if (insured) {
      if (insured === "da" || insured === "nu") insurance.insured = insured === "da";
      else problems.push("Asigurat: răspuns necunoscut.");
    }
    for (const [key, label, max] of [
      ["houseCode", "Casa de asigurări", 20],
      ["category", "Categorie", 20],
      ["exemptionBasis", "Scutire", 200],
    ] as const) {
      const v = text(raw[key]);
      if (!v) continue;
      if (v.length > max) problems.push(`${label}: cel mult ${max} de caractere.`);
      else insurance[key] = v;
    }
    for (const [key, label] of [
      ["validFrom", "Asigurat de la"],
      ["validTo", "Asigurat până la"],
    ] as const) {
      const v = text(raw[key]);
      if (!v) continue;
      if (!DAY.test(v) || Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())) problems.push(`${label}: dată invalidă.`);
      else insurance[key] = v;
    }
    if (insurance.validFrom && insurance.validTo && insurance.validTo < insurance.validFrom) {
      problems.push("Valabilitatea asigurării se termină înainte să înceapă.");
    }
    if (Object.keys(insurance).length === 0) insurance = undefined;
  }

  return { identity, familyDoctor: familyDoctor && familyDoctor.length <= 160 ? familyDoctor : undefined, insurance, problems };
}

/** What the record holds now, in the same words as a proposal. */
export type IdentitySnapshot = {
  [K in keyof Required<IdentityChanges>]: string | null;
} & {
  familyDoctor: string | null;
  insurance: { [K in keyof Required<InsuranceChanges>]: InsuranceChanges[K] | null };
};

export type DiffRow = { label: string; before: string | null; after: string };

const IDENTITY_LABELS: [keyof IdentityChanges, string][] = [
  ["firstName", "Prenume"],
  ["familyName", "Nume"],
  ["cnp", "CNP"],
  ["dateOfBirth", "Data nașterii"],
  ["sex", "Sex"],
  ["phone", "Telefon"],
  ["email", "Email"],
  ["citizenship", "Cetățenie"],
  ["idDocType", "Tip act de identitate"],
  ["idDocNumber", "Serie și număr act"],
  ["addressLine", "Adresă: stradă și număr"],
  ["addressCity", "Localitate"],
  ["addressCounty", "Județ"],
];

const INSURANCE_LABELS: [keyof InsuranceChanges, string][] = [
  ["insured", "Asigurat"],
  ["houseCode", "Casa de asigurări"],
  ["category", "Categorie de asigurat"],
  ["exemptionBasis", "Scutire de coplată"],
  ["validFrom", "Asigurat de la"],
  ["validTo", "Asigurat până la"],
];

const SEX_WORD: Record<string, string> = { M: "Masculin", F: "Feminin", unspecified: "Nespecificat" };
const DOC_WORD: Record<string, string> = { CI: "Carte de identitate", passport: "Pașaport", other: "Alt act" };

function shown(key: string, v: string | boolean | null | undefined): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return v ? "Da" : "Nu";
  if (key === "sex") return SEX_WORD[v] ?? v;
  if (key === "idDocType") return DOC_WORD[v] ?? v;
  if (DAY.test(v)) {
    const [y, m, d] = v.split("-");
    return `${d}.${m}.${y}`;
  }
  return v;
}

/**
 * What the proposal contradicts in the record as it stands: a birth date
 * other than the one the record's CNP says.
 */
export function recordProblems(record: IdentitySnapshot, changes: ProposalChanges): string[] {
  const born = changes.identity.dateOfBirth;
  if (!born || changes.identity.cnp || !record.cnp) return [];
  const facts = cnpFacts(record.cnp);
  return facts && facts.dateOfBirth !== born ? ["Data nașterii nu se potrivește cu CNP-ul din fișă."] : [];
}

/** Old → new for every value the proposal would change; unchanged values are left out. */
export function proposalDiff(record: IdentitySnapshot, changes: ProposalChanges): DiffRow[] {
  const rows: DiffRow[] = [];
  const add = (key: string, label: string, before: string | boolean | null, after: string | boolean | undefined) => {
    if (after === undefined) return;
    const b = shown(key, before);
    const a = shown(key, after);
    if (a !== null && a !== b) rows.push({ label, before: b, after: a });
  };
  for (const [key, label] of IDENTITY_LABELS) add(key, label, record[key], changes.identity[key]);
  add("familyDoctor", "Medic de familie", record.familyDoctor, changes.familyDoctor);
  for (const [key, label] of INSURANCE_LABELS) {
    add(key, label, record.insurance[key] ?? null, changes.insurance?.[key]);
  }
  return rows;
}
