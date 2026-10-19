// Provider-agnostic signing seam (docs/brief-digital-signature-en.md §3.2).
//
// The platform never generates, holds or uses private keys. A provider is
// whoever does: the physician's token through the local agent, a trust
// service provider's remote-signing API, or — the v0 path — nobody, because
// the document is printed and signed by hand.

export type SignatureLevel = "NONE" | "AES" | "QES" | "SEAL";

// CMS is what CNAS (SIUI/SIPE) expects over XML; PAdES is for PDFs.
export type SignatureFormat = "PAdES" | "XAdES" | "CAdES" | "CMS";

export type CredentialType = "agent" | "cloud_csc" | "manual";

/** What can be signed. Mirrors tier2.document_signature.document_kind (0083). */
export type SignedDocumentKind =
  | "issued_document"
  | "referral"
  | "medical_certificate"
  | "prescription"
  | "cnas_prescription"
  | "cnas_report";

export type DocumentToSign = { id: string; bytes: Uint8Array };

export type SignedDocument = {
  id: string;
  /** The artefact to store: the input itself for NONE, the signed file otherwise. */
  bytes: Uint8Array;
  level: SignatureLevel;
  format: SignatureFormat | null;
  unsignedHash: string;
  signedHash: string | null;
  providerReference: string | null;
  timestampAuthority: string | null;
};

/** Opaque authorisation handle. Never key material. */
export type SessionHandle = { providerId: string; credentialId: string; opaque?: string };

export type VerificationResult = {
  status: "valid" | "invalid" | "unverified" | "expired";
  detail?: string;
};

export interface SignatureProvider {
  readonly id: string;
  capabilities(): {
    levels: SignatureLevel[];
    formats: SignatureFormat[];
    batch: boolean;
    maxBatchSize?: number;
    sessionWindowSeconds?: number;
  };
  beginSession(credentialId: string): Promise<SessionHandle>;
  sign(input: {
    documents: DocumentToSign[];
    session: SessionHandle;
    level: SignatureLevel;
    format: SignatureFormat | null;
  }): Promise<SignedDocument[]>;
  verify(signedBytes: Uint8Array): Promise<VerificationResult>;
}
