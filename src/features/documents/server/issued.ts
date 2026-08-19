import "server-only";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// Issued documents for one patient (W7 UI, plan phase B).
//
// ⚠️ THE READ PATH THAT DID NOT EXIST. archiveIssuedDocument writes rows into
// tier2.lab_documents with kind='issued_document' (archive.ts:85-100), and
// listReferralsForContext lists REFERRALS — a different table with a different
// lifecycle. Nothing listed what had actually been issued to a patient, so a
// physician had no way to answer "what have we given this person".
//
// ⚠️ IT DELIBERATELY DOES NOT LIST EVERY DOCUMENT. tier2.lab_documents now
// holds seven kinds (0067) — lab reports, imaging, external letters, legacy
// records, signed consents, patient uploads and issued documents. This returns
// only what the PRACTICE ISSUED, because that is a different question from
// "what is in this patient's file", and conflating them would put a patient's
// own upload in a list titled "documents we issued".

export type IssuedDocument = {
  id: string;
  title: string;
  visitId: string | null;
  byteSize: number;
  /** Content hash — what makes an issued PDF provable as unmodified. */
  sha256: string | null;
  issuedAt: string;
};

export async function listIssuedDocumentsForContext(
  ctx: PracticeContext,
  patientId: string,
): Promise<IssuedDocument[]> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_document.read",
      resourceTable: "tier2.lab_documents",
      patientId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id, file_name, visit_id, byte_size, sha256, created_at
        from tier2.lab_documents
        where patient_id = ${patientId}
          and practice_id = ${ctx.practiceId}
          and kind = 'issued_document'
        order by created_at desc
      `)) as unknown as {
        id: string;
        file_name: string;
        visit_id: string | null;
        byte_size: number;
        sha256: string | null;
        created_at: string | Date;
      }[],
  );

  return (rows ?? []).map((r) => ({
    id: r.id,
    title: r.file_name,
    visitId: r.visit_id,
    byteSize: Number(r.byte_size),
    sha256: r.sha256,
    issuedAt: new Date(r.created_at).toISOString(),
  }));
}
