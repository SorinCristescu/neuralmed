// When two medication lines name the same drug (7.13, #179). Shared by the
// „adaugă și la medicația curentă” write (no duplicate in the record) and the
// merge of the physician's picks with the scribe's extraction.
//
// Deliberately strict: a false match silently drops a drug, a missed match
// only leaves a duplicate line the physician rejects. So: the same CIM code
// when both lines are bound to the nomenclator, else the same name once case,
// diacritics, punctuation and spacing are ignored. Nothing fuzzier.

export type DrugRef = { drug: string; cimCode?: string | null };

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
  return normalizeDrugName(a.drug) === normalizeDrugName(b.drug);
}
