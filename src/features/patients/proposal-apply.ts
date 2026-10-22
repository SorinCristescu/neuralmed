// What accepting a patient's proposed identity / insurance change writes
// (docs/plans/formulare-pacient-e2e.md, Pas 4). Before, «Acceptă» only marked
// the proposal and someone retyped the values into the record.
//
// Same rules as the record's own editing: only the values the record allows
// (sex, document type), bounded lengths, real dates. A value that fails is
// reported, and NOTHING of that proposal is applied, so a half-applied
// identity never exists. Client-safe and pure: the server applies the result.

export type IdentityChanges = Partial<{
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
const DOC = new Set(["CI", "passport", "other"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function proposalChanges(payload: Record<string, unknown>): ProposalChanges {
  const problems: string[] = [];
  const identity: IdentityChanges = {};
  const bounded = (key: keyof IdentityChanges, label: string, max: number) => {
    const v = text(payload[key]);
    if (!v) return;
    if (v.length > max) problems.push(`${label}: cel mult ${max} caractere.`);
    else identity[key] = v;
  };

  const sex = text(payload.sex);
  if (sex) {
    if (SEX.has(sex)) identity.sex = sex;
    else problems.push("Sex: valoare necunoscută.");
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
      if (v.length > max) problems.push(`${label}: cel mult ${max} caractere.`);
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
