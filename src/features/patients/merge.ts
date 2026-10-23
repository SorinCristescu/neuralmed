// Unirea fișelor (spec #1, D16): which identity the Fișa principală carries
// after two records of one person are joined. Pure and client-safe: the merge
// screen shows the same rows the server applies.
//
// The Fișa principală's values stay; its empty fields take the other record's;
// where both hold different values a person chooses (the main record's by
// default). Two different valid CNPs are two people: nothing is joined.

import { z } from "zod";

export const MERGE_FIELDS = [
  ["first_name", "Prenume"],
  ["family_name", "Nume"],
  ["cnp", "CNP"],
  ["date_of_birth", "Data nașterii"],
  ["sex", "Sex"],
  ["phone", "Telefon"],
  ["email", "Email"],
  ["citizenship", "Cetățenie"],
  ["id_doc_type", "Tip act de identitate"],
  ["id_doc_number", "Serie și număr act"],
  ["address_line", "Adresă: stradă și număr"],
  ["address_city", "Localitate"],
  ["address_county", "Județ"],
  ["family_doctor", "Medic de familie"],
] as const;

export type MergeField = (typeof MERGE_FIELDS)[number][0];

/** One record as the merge compares it. */
export type MergeRecord = { [F in MergeField]: string | null } & {
  fullName: string;
  /** The stored CNP passed the checksum. */
  cnpValid: boolean;
};

/** Which record's value a person chose where both differ. */
export type MergeChoices = Partial<Record<MergeField, "keep" | "absorb">>;

export type MergeRow = {
  field: MergeField;
  label: string;
  keep: string | null;
  absorb: string | null;
  /** Both hold a value and they differ: a person chooses. */
  conflict: boolean;
  /** Whose value the Fișa principală carries after the merge. */
  from: "keep" | "absorb";
};

export type MergeOutcome = {
  identity: { [F in MergeField]: string | null } & { cnp_valid: boolean };
  /** The whole name the Fișa principală will carry: what the person types to confirm. */
  fullName: string;
  rows: MergeRow[];
  /** Why these two cannot be joined, or null. */
  blocked: string | null;
};

/** Why two records with different valid CNPs are never joined. */
export const DIFFERENT_CNPS = "Fișele au CNP-uri valide diferite: sunt două persoane și nu se pot uni.";

const empty = (v: string | null) => v === null || v.trim() === "";

function normal(v: string): string {
  return v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function mergeIdentity(keep: MergeRecord, absorb: MergeRecord, choices: MergeChoices): MergeOutcome {
  const rows: MergeRow[] = MERGE_FIELDS.map(([field, label]) => {
    const k = keep[field];
    const a = absorb[field];
    const conflict = !empty(k) && !empty(a) && normal(k!) !== normal(a!);
    const from = conflict ? (choices[field] ?? "keep") : empty(k) && !empty(a) ? "absorb" : "keep";
    return { field, label, keep: k, absorb: a, conflict, from };
  });
  const value = (field: MergeField) => {
    const row = rows.find((r) => r.field === field)!;
    const v = row.from === "keep" ? row.keep : row.absorb;
    return empty(v) ? null : v;
  };
  const values = Object.fromEntries(MERGE_FIELDS.map(([f]) => [f, value(f)])) as { [F in MergeField]: string | null };
  const cnpFrom = rows.find((r) => r.field === "cnp")!.from;
  const identity = {
    ...values,
    cnp_valid: values.cnp !== null && (cnpFrom === "keep" ? keep.cnpValid : absorb.cnpValid),
  };

  const fullName =
    [identity.first_name, identity.family_name].filter(Boolean).join(" ") || keep.fullName || absorb.fullName;
  const blocked =
    keep.cnpValid && absorb.cnpValid && keep.cnp !== absorb.cnp ? DIFFERENT_CNPS : null;
  return { identity, fullName, rows, blocked };
}

const FIELD_NAMES = MERGE_FIELDS.map(([f]) => f) as [MergeField, ...MergeField[]];

/**
 * What «Unește fișele» sends. The choices name only the fields where both
 * records differ — usually none — so every key is optional.
 */
export const mergeInputSchema = z.object({
  keepId: z.uuid(),
  absorbId: z.uuid(),
  choices: z.partialRecord(z.enum(FIELD_NAMES), z.enum(["keep", "absorb"])),
  typedName: z.string().max(200),
});

/** The typed confirmation: the whole name, case, spacing and diacritics aside. */
export function typedNameMatches(typed: string, fullName: string): boolean {
  const t = normal(typed);
  return t !== "" && t === normal(fullName);
}
