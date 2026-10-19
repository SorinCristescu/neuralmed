import "server-only";

import {
  archiveIssuedDocument,
  type ArchivedDocument,
} from "@/features/documents/server/archive";
import type { PracticeContext } from "@/lib/auth/context";
import { signaturePolicy, type PracticeSigningPrefs } from "@/lib/signing/policy";
import { providerFor } from "@/lib/signing/registry";
import type { SignedDocumentKind } from "@/lib/signing/types";

// The one way an issued PDF is frozen: sign (per policy), then archive the
// signed bytes together with the signature record.
//
//   rendered PDF ─► signaturePolicy(kind) ─► provider.sign ─► archive + record
//
// Every issue path (free-text documents, form documents, referrals) goes
// through here, so the rule "a document that needs a signature is never issued
// without one" (brief §6.4) lives in a single place.
//
// v0: every policy resolves to the handwritten path. When a practice opts into
// qualified PAdES before a provider is connected, issuing is REFUSED rather
// than silently downgraded to paper.

export type SignAndArchiveFailure =
  | { code: "NO_PARAFA"; message: string }
  | { code: "SIGNING_UNAVAILABLE"; message: string }
  | { code: "ARCHIVE_FAILED"; message: string };

export async function signAndArchive(
  ctx: PracticeContext,
  input: {
    documentKind: SignedDocumentKind;
    patientId: string;
    visitId?: string;
    title: string;
    bytes: Uint8Array;
    /** The physician's parafă as printed on the document; snapshotted here. */
    parafa: string | null | undefined;
    prefs?: PracticeSigningPrefs;
  },
): Promise<
  | { ok: true; document: ArchivedDocument & { signatureId: string } }
  | { ok: false; error: SignAndArchiveFailure }
> {
  const parafa = input.parafa?.trim();
  if (!parafa) {
    return {
      ok: false,
      error: {
        code: "NO_PARAFA",
        message: "Completați codul de parafă în Profil → Date personale înainte de a emite documente.",
      },
    };
  }

  const policy = signaturePolicy(input.documentKind, input.prefs);
  if (policy.level !== "NONE") {
    return {
      ok: false,
      error: {
        code: "SIGNING_UNAVAILABLE",
        message:
          "Cabinetul cere semnătură electronică calificată pentru acest document, dar nu este conectat încă un certificat.",
      },
    };
  }

  const provider = providerFor("manual");
  const session = await provider.beginSession("manual");
  const [signed] = await provider.sign({
    documents: [{ id: "document", bytes: input.bytes }],
    session,
    level: policy.level,
    format: policy.format,
  });

  const archived = await archiveIssuedDocument(ctx, {
    patientId: input.patientId,
    visitId: input.visitId,
    title: input.title,
    bytes: signed.bytes,
    signature: {
      documentKind: input.documentKind,
      signerParafa: parafa,
      credentialId: null,
      level: signed.level,
      format: signed.format,
      unsignedHash: signed.unsignedHash,
      signedHash: signed.signedHash,
      providerReference: signed.providerReference,
      timestampAuthority: signed.timestampAuthority,
    },
  });
  if (!archived.ok) {
    return { ok: false, error: { code: "ARCHIVE_FAILED", message: archived.error } };
  }
  return {
    ok: true,
    document: { ...archived.document, signatureId: archived.document.signatureId as string },
  };
}
