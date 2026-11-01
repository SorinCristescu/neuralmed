// When two medication lines name the same drug (7.13, #179). Shared by the
// „adaugă și la medicația curentă” write (no duplicate in the record) and the
// merge of the physician's picks with the scribe's extraction.
//
// Deliberately strict: a false match silently drops a drug, a missed match
// only leaves a duplicate line the physician rejects. So: the same CIM code
// when both lines are bound to the nomenclator, else the same name once case,
// diacritics, punctuation and spacing are ignored, else the same base name
// with the same known strength („Aspenter 75 mg” = „Aspenter”, dose 75 mg).
// An unknown strength on either side is no match. Nothing fuzzier.

export type DrugRef = { drug: string; cimCode?: string | null; dose?: string | null };

// A strength: a number (decimal comma or point, optionally „x/y”) and a unit.
const STRENGTH = /(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?)?)\s*(mg|g|mcg|µg|ug|ml|ui|iu|%)(?![\p{L}])/iu;

function strengthOf(text: string | null | undefined): string | null {
  const m = text ? STRENGTH.exec(text) : null;
  if (!m) return null;
  return `${m[1].replace(/\s+/g, "").replace(/,/g, ".")} ${m[2].toLowerCase().replace("µg", "mcg").replace("ug", "mcg")}`;
}

function baseName(drug: string): string {
  const m = STRENGTH.exec(drug);
  return normalizeDrugName(m ? drug.slice(0, m.index) : drug);
}

export function normalizeDrugName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function sameMedication(a: DrugRef, b: DrugRef): boolean {
  if (a.cimCode && b.cimCode) return a.cimCode === b.cimCode;
  if (normalizeDrugName(a.drug) === normalizeDrugName(b.drug)) return true;
  if (!baseName(a.drug) || baseName(a.drug) !== baseName(b.drug)) return false;
  const sa = strengthOf(a.drug) ?? strengthOf(a.dose);
  const sb = strengthOf(b.drug) ?? strengthOf(b.dose);
  return sa !== null && sa === sb;
}
