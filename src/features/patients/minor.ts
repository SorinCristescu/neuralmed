import { cnpFacts } from "@/lib/cnp";

// Minori și Aparținător (spec #1, D10): what the form and the server share,
// without the validator (the form ships to the browser).

/** How an Aparținător is related to the minor. */
export const GUARDIAN_RELATIONS = ["mamă", "tată", "tutore"] as const;

export type GuardianRelation = (typeof GUARDIAN_RELATIONS)[number];

/** What a minor without a complete Aparținător is told, on the form and by the server. */
export const MINOR_NEEDS_GUARDIAN = "Pacientul este minor: completați aparținătorul (nume, relație, telefon).";

/** How the relation reads on a button or a list. */
export const RELATION_LABEL: Record<GuardianRelation, string> = { mamă: "Mamă", tată: "Tată", tutore: "Tutore" };

/** The birth date the form states: typed, or the CNP's. */
export function statedBirthDate(v: { cnp?: string | null; dateOfBirth?: string | null }): string | null {
  return v.dateOfBirth || (v.cnp ? (cnpFacts(v.cnp.trim())?.dateOfBirth ?? null) : null);
}
