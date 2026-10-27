import "server-only";

import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import type { SignatureFormat, SignatureLevel, SignedDocumentKind } from "@/lib/signing/types";
import { ensureLabDocsBucket, LAB_DOCS_BUCKET, storageAdmin } from "@/lib/storage/client";
import { requestRecordNews } from "@/features/portal/server/record-news";

// Archiving an issued document (W7, spec §5.4 :961).
//
//   "Rendered PDF is stored in patient_document (kind issued_document) and
//    linked from the referral/certificate row."
//
// ── WHY THIS IS NOT "JUST SAVE THE PDF" ────────────────────────────────────
// The referral PDF route renders on demand from the referral row, which is
// fine for a preview and NOT fine as the record of what was issued. A referral
// row is mutable while in draft; a template can be edited; a physician's parafa
// can change. Re-rendering next year would produce a document that differs
// from the one the patient was handed, with nothing to show which was real.
//
// So issuing FREEZES the bytes: rendered once, stored once, hashed, and linked.
// The sha256 is what makes it evidence rather than a copy — an issued document
// can be shown unmodified since issue.
//
// ⚠️ ORDER MATTERS AND IS THE SAME AS lab/server/documents.ts:110-113. Blob
// first, row second: a metadata row without bytes renders a broken entry in
// the patient's record, while an orphan blob under a random UUID is
// unreachable (nothing resolves storage paths except through a row) and merely
// wastes bytes. The cheap failure is the one to prefer.

export type ArchivedDocument = {
  documentId: string;
  storagePath: string;
  sha256: string;
  byteSize: number;
  /** tier2.document_signature row written with the document (0083). */
  signatureId: string | null;
};

/**
 * The signature record stored WITH the archived document, in the same
 * transaction: an issued document never exists without the record of how it
 * was signed (brief §6.4). Built by sign-step.ts, never by hand.
 */
export type SignatureRecordInput = {
  documentKind: SignedDocumentKind;
  signerParafa: string;
  credentialId: string | null;
  level: SignatureLevel;
  format: SignatureFormat | null;
  unsignedHash: string;
  signedHash: string | null;
  providerReference: string | null;
  timestampAuthority: string | null;
};

/**
 * Store an issued PDF as a `issued_document` row and return its id, for the
 * caller to link into referral.document_id / medical_certificate.document_id.
 *
 * Reuses the lab-documents bucket because it is the SAME TABLE (0067 extended
 * tier2.lab_documents into the spec's patient_document). A separate bucket
 * would put two kinds of row in one table but their bytes in two places, and
 * the serving route resolves the path through the row either way.
 */
export async function archiveIssuedDocument(
  ctx: PracticeContext,
  input: {
    patientId: string;
    visitId?: string;
    /** Display title, e.g. "Scrisoare medicală — 2026-03-15". */
    title: string;
    bytes: Uint8Array;
    signature?: SignatureRecordInput;
  },
): Promise<{ ok: true; document: ArchivedDocument } | { ok: false; error: string }> {
  const documentId = randomUUID();
  const signatureId = input.signature ? randomUUID() : null;
  // The path prefix doubles as the tenancy check, exactly as 0056 established.
  const storagePath = `${ctx.practiceId}/${input.patientId}/${documentId}.pdf`;
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");

  await ensureLabDocsBucket();
  const upload = await storageAdmin.storage
    .from(LAB_DOCS_BUCKET)
    .upload(storagePath, input.bytes, {
      contentType: "application/pdf",
      upsert: false,
    });
  if (upload.error) {
    return { ok: false, error: upload.error.message };
  }

  const inserted = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_document.write",
      resourceTable: "tier2.lab_documents",
      resourceId: documentId,
      patientId: input.patientId,
    },
    async (tx) => {
      const sig = input.signature;
      if (sig && signatureId) {
        // Signature first: lab_documents.signature_id references it.
        await tx.execute(sql`
          insert into tier2.document_signature
            (id, practice_id, patient_id, document_kind, document_id,
             signer_member_id, signer_parafa, credential_id,
             signature_level, signature_format, unsigned_hash, signed_hash,
             signed_path, timestamp_authority, provider_reference)
          values (${signatureId}, ${ctx.practiceId}, ${input.patientId},
                  ${sig.documentKind}, ${documentId},
                  ${ctx.memberId}, ${sig.signerParafa}, ${sig.credentialId},
                  ${sig.level}, ${sig.format}, ${sig.unsignedHash}, ${sig.signedHash},
                  ${sig.signedHash ? storagePath : null},
                  ${sig.timestampAuthority}, ${sig.providerReference})
        `);
      }
      return (await tx.execute(sql`
        insert into tier2.lab_documents
          (id, practice_id, patient_id, physician_id, visit_id, kind, source,
           file_name, content_type, byte_size, storage_path, sha256,
           reviewed_by, reviewed_at, signature_id)
        values (${documentId}, ${ctx.practiceId}, ${input.patientId},
                ${ctx.memberId}, ${input.visitId ?? null},
                'issued_document', 'practice',
                ${input.title}, 'application/pdf',
                ${input.bytes.length}, ${storagePath}, ${sha256},
                -- An issued document is reviewed BY DEFINITION: a physician
                -- confirmed it before it could be issued (0067's
                -- issue_requires_confirmation). The unreviewed marker exists
                -- for documents that arrive from outside — a patient upload,
                -- a scanned external letter — not for what we ourselves signed.
                ${ctx.memberId}, now(), ${signatureId})
        returning id
      `)) as unknown as { id: string }[];
    },
  ).catch(() => [] as { id: string }[]);

  if (inserted.length === 0) {
    // FK to an unknown patient, or RLS refused. Same failure either way,
    // nothing an attacker can distinguish (the 0056 precedent).
    return { ok: false, error: "Pacientul nu a fost găsit." };
  }

  // Issued and frozen: the patient finds it in the portal's Fișa and is told
  // so by e-mail and push (#91), debounced, without the title.
  await requestRecordNews({ practiceId: ctx.practiceId, patientId: input.patientId, kind: "document" });

  return {
    ok: true,
    document: {
      documentId,
      storagePath,
      sha256,
      byteSize: input.bytes.length,
      signatureId,
    },
  };
}

/**
 * Link an archived document to the referral it was issued from, and mark the
 * referral issued.
 *
 * ⚠️ The status flip to 'issued' is guarded by 0067's
 * referral_letters_issue_requires_confirmation: without confirmed_by,
 * confirmed_at AND issued_at the UPDATE fails. This function sets issued_at
 * and relies on the row already carrying the confirmation — it deliberately
 * does NOT set confirmed_by itself, because that would let issuing confirm on
 * the physician's behalf, which is the exact 🔴 human-in-the-loop step §5.4
 * requires.
 */
export async function markReferralIssued(
  ctx: PracticeContext,
  input: {
    referralId: string;
    documentId: string;
    deliveredVia: "printed" | "portal" | "whatsapp" | "email";
    signatureId?: string | null;
  },
): Promise<{ ok: boolean }> {
  const updated = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "referral.write",
      resourceTable: "tier2.referral_letters",
      resourceId: input.referralId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.referral_letters
        set status = 'issued',
            issued_at = now(),
            document_id = ${input.documentId},
            delivered_via = ${input.deliveredVia},
            signature_id = ${input.signatureId ?? null}
        where id = ${input.referralId}
          and status = 'confirmed'
          and confirmed_at is not null
        returning id
      `)) as unknown as { id: string }[],
  ).catch(() => []);
  return { ok: updated.length > 0 };
}
