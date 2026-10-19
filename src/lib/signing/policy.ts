import type { SignatureFormat, SignatureLevel, SignedDocumentKind } from "@/lib/signing/types";

// Which signature each kind of document needs (brief §2, corrected by the
// 2026 PIAS research — see the signing plan).
//
//   - E-prescriptions sent to SIPE: CMS signature with the prescribing
//     doctor's qualified certificate (Ordin 674/252/2012 as amended by
//     1327/2022; PIAS spec §5.17). With it, the printout needs no handwritten
//     signature or stamp.
//   - SIUI reports / e-invoices: CMS with a qualified certificate (spec §5.4).
//   - PDFs handed to patients (letters, referrals, certificates, the portal
//     prescription): printed + handwritten signature + parafă is valid, so
//     NONE by default. A practice can opt into qualified PAdES once a signing
//     provider is connected.
//
// ⚠️ Referrals: no rule found yet that removes the paper signature (a July
// 2026 CNAS draft would make them electronic-only). Revisit when it is final.

export type SignaturePolicy = {
  level: SignatureLevel;
  format: SignatureFormat | null;
  /** true ⇒ the document cannot reach `issued` without a signature record. */
  required: boolean;
};

export type PracticeSigningPrefs = {
  /** Sign letters, referrals and certificates with qualified PAdES. */
  padesForPdfs?: boolean;
};

const HANDWRITTEN: SignaturePolicy = { level: "NONE", format: null, required: false };

export function signaturePolicy(
  kind: SignedDocumentKind,
  prefs: PracticeSigningPrefs = {},
): SignaturePolicy {
  switch (kind) {
    case "cnas_prescription":
    case "cnas_report":
      return { level: "QES", format: "CMS", required: true };
    case "issued_document":
    case "referral":
    case "medical_certificate":
    case "prescription":
      return prefs.padesForPdfs
        ? { level: "QES", format: "PAdES", required: true }
        : HANDWRITTEN;
  }
}
