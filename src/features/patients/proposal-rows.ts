// What a pending Propunere de modificare says, row by row, in the Fișa's own
// wording. Identity keys (demographics) and clinical keys share some names
// ("category"), so the target picks the labels.

export const CATEGORY_LABEL: Record<string, string> = {
  family: "Antecedente heredo-colaterale",
  personal_pathological: "Antecedente personale patologice",
  personal_physiological: "Antecedente personale fiziologice",
  surgical: "Intervenții chirurgicale",
  risk_factor: "Factori de risc",
  immunisation: "Imunizări",
};

// Proposal payload keys → the wording the Fișa medicală uses. Unknown keys
// still render (label = key) so nothing a patient sent is hidden.
const FIELD_LABEL: Record<string, string> = {
  sex: "Sex",
  citizenship: "Cetățenie",
  idDocType: "Tip act de identitate",
  idDocNumber: "Serie și număr act",
  address: "Adresă",
  addressLine: "Adresă",
  addressCity: "Localitate",
  addressCounty: "Județ",
  validFrom: "Asigurat de la",
  validTo: "Asigurat până la",
  familyDoctor: "Medic de familie",
  insured: "Asigurat",
  houseCode: "Casa de asigurări",
  category: "Categorie de asigurat",
  exemptionBasis: "Scutire de coplată",
};
const VALUE_LABEL: Record<string, string> = {
  M: "Masculin",
  F: "Feminin",
  unspecified: "Nespecificat",
  CI: "CI",
  passport: "Pașaport",
  other: "Alt act",
  da: "Da",
  nu: "Nu",
};

const CLINICAL_FIELD_LABEL: Record<string, string> = {
  category: "Categorie",
  description: "Descriere",
  name: "Denumire",
  dose: "Doză",
  frequency: "Frecvență",
  text: "Descriere",
};

export function proposalRows(target: string, payload: Record<string, unknown>): [string, string][] {
  const clinical = target !== "demographics";
  const rows: [string, string][] = [];
  const add = (k: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return;
    const text = typeof v === "string" ? (VALUE_LABEL[v] ?? v) : JSON.stringify(v);
    const label = clinical ? CLINICAL_FIELD_LABEL[k] : FIELD_LABEL[k];
    const shown = clinical && k === "category" && typeof v === "string" ? (CATEGORY_LABEL[v] ?? v) : text;
    rows.push([label ?? k, shown]);
  };
  for (const [k, v] of Object.entries(payload)) {
    if (k === "source") continue;
    if (k === "insurance" && v && typeof v === "object") {
      for (const [ik, iv] of Object.entries(v as Record<string, unknown>)) add(ik, iv);
    } else add(k, v);
  }
  return rows;
}
