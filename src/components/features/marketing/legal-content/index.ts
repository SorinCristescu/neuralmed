import { DPA } from "./dpa";
import { PRIVACY } from "./privacy";
import { TERMS } from "./terms";

export { DPA, PRIVACY, TERMS };
export type { LegalDoc } from "./types";

export const LEGAL_DOCS = [PRIVACY, TERMS, DPA];

// Footer and form links. Paths match the routes under (marketing).
export const LEGAL_LINKS = [
  { href: "/confidentialitate", ro: "Confidențialitate", en: "Privacy" },
  { href: "/termeni", ro: "Termeni", en: "Terms" },
  { href: "/dpa", ro: "Acord de prelucrare (DPA)", en: "Data processing (DPA)" },
] as const;
