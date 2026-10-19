import type { DocumentKind } from "@/features/documents/catalogue";

// The document kinds as a runtime list, for zod enums (client-safe). Kept
// exhaustive against the catalogue's DocumentKind union by the `satisfies`.
export const DOCUMENT_KINDS = [
  "specialist_referral",
  "paraclinical_referral",
  "medical_letter",
  "private_referral",
  "investigation_recommendation",
  "hospitalisation_referral",
  "sick_leave",
  "medical_attestation",
  "device_recommendation",
  "visit_summary",
  "second_opinion",
] as const satisfies readonly DocumentKind[];

// Compile-time check the other way: every DocumentKind is listed above.
type Missing = Exclude<DocumentKind, (typeof DOCUMENT_KINDS)[number]>;
const _exhaustive: Missing extends never ? true : never = true;
void _exhaustive;
