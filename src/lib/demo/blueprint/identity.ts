import type { CnasClass } from "@/lib/demo/blueprint/types";

// Fictional identities for demo patients.
//
// THE NAMES are the same in every cabinet. THE CNP AND THE PHONE are not:
// tier2.patients.cnp is unique ACROSS ALL PRACTICES (patients_cnp_unique_idx),
// and a phone number is how messaging finds a patient, so two demo cabinets
// alive at the same time must never share either. Each cabinet gets
// a SLOT (0, 1, 2, … — its rank among demo practices, see ../seed.ts) and the
// identities are derived from (slot, patient index):
//
//   phone  +40 700 SSS III   SSS = slot (000–999), III = 010 + patient index.
//          Slot 0 gives +40700000010 … +40700000059 for the 50 documented
//          patients. +40 700 is not allocated to any Romanian operator.
//
//   CNP    S YY MM DD JJ NNN C   (checksum-valid, src/lib/cnp.ts)
//          JJ = 80–99: county codes that DO NOT EXIST (real ones are 01–46,
//          51, 52, plus the retired Bucharest sectors 47/48 that older real
//          CNPs still carry), so a demo CNP can never be a real person's.
//          The control digit C is what the CNAS simulator reads (even →
//          insured, odd → not insured, 0 → SOAP fault). For each patient, the
//          (JJ, NNN) pairs are walked in a fixed order, keeping only those
//          whose control digit falls in the patient's CNAS class; slot k takes
//          the k-th. Different slots → different CNPs for the same patient;
//          different patients → different birth dates. ~1 800 slots fit even
//          the rarest class ("error", 1 control digit in 11).

const CNP_WEIGHTS = [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9];
export const FAKE_COUNTY_CODES = Array.from({ length: 20 }, (_, i) => String(80 + i));

function controlDigit(first12: string): number {
  const sum = CNP_WEIGHTS.reduce((acc, w, i) => acc + w * Number(first12[i]), 0);
  return sum % 11 === 10 ? 1 : sum % 11;
}

function inClass(c: number, cls: CnasClass): boolean {
  if (cls === "error") return c === 0;
  if (cls === "insured") return c !== 0 && c % 2 === 0;
  return c % 2 === 1;
}

/** Checksum-valid fake CNP; see the header for the scheme. */
export function demoCnp(input: { dob: string; sex: "M" | "F"; cnas: CnasClass; slot: number }): string {
  const year = Number(input.dob.slice(0, 4));
  const male = input.sex === "M";
  const s = year >= 2000 ? (male ? "5" : "6") : male ? "1" : "2";
  const head = `${s}${input.dob.slice(2, 4)}${input.dob.slice(5, 7)}${input.dob.slice(8, 10)}`;
  let seen = 0;
  for (let n = 1; n <= 999; n++) {
    for (const jj of FAKE_COUNTY_CODES) {
      const first12 = `${head}${jj}${String(n).padStart(3, "0")}`;
      const c = controlDigit(first12);
      if (!inClass(c, input.cnas)) continue;
      if (seen === input.slot) return `${first12}${c}`;
      seen++;
    }
  }
  throw new Error(`demoCnp: slot ${input.slot} exhausted for class ${input.cnas}`);
}

export const MAX_DEMO_SLOT = 999;

/** +40 700 SSS III — see the header. */
export function demoPhone(slot: number, index: number): string {
  if (slot < 0 || slot > MAX_DEMO_SLOT) throw new Error(`demoPhone: slot ${slot} out of range`);
  return `+40700${String(slot).padStart(3, "0")}${String(10 + index).padStart(3, "0")}`;
}

/**
 * The one foreign number of a cabinet (a Romanian living abroad): +44 7700
 * 900SSS, the UK range Ofcom keeps for fiction, so it is nobody's phone.
 */
export function foreignDemoPhone(slot: number): string {
  if (slot < 0 || slot > MAX_DEMO_SLOT) throw new Error(`foreignDemoPhone: slot ${slot} out of range`);
  return `+447700900${String(slot).padStart(3, "0")}`;
}

/** Diacritics folded, lower case: "Ștefănescu" → "stefanescu". */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[^a-zA-Z]/g, "")
    .toLowerCase();
}

/** nume.prenume@example.com (RFC 2606: never routable). */
export function demoEmail(familyName: string, firstName: string): string {
  return `${fold(familyName)}.${fold(firstName)}@example.com`;
}
