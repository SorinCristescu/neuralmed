import "server-only";

import { createElement } from "react";

import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";

import { markReferralIssued } from "@/features/documents/server/archive";
import { getReferralForPdfForContext } from "@/features/documents/server/referral";
import { signAndArchive } from "@/features/documents/server/sign-step";
import type { PracticeContext } from "@/lib/auth/context";
import { ReferralPdf } from "@/lib/pdf/referral";

// Issuing a confirmed referral: render it ONCE, sign it per policy, archive
// the bytes with their hash and signature record, and flip the letter to
// 'issued'. From then on the PDF route serves the archived copy, never a fresh
// render (archive.ts explains why a re-render is not the issued document).
//
// Idempotent: an already-issued letter returns its existing document.

export async function issueReferralForContext(
  ctx: PracticeContext,
  params: { referralId: string },
): Promise<{ ok: true; documentId: string } | { ok: false; message: string }> {
  const source = await getReferralForPdfForContext(ctx, params);
  if (!source.ok) return { ok: false, message: source.error.message };
  if (source.status === "issued" && source.documentId) {
    return { ok: true, documentId: source.documentId };
  }

  const pdf = await renderToBuffer(
    createElement(ReferralPdf, { data: source.data }) as React.ReactElement<DocumentProps>,
  );

  const archived = await signAndArchive(ctx, {
    documentKind: "referral",
    patientId: source.patientId,
    visitId: source.visitId ?? undefined,
    title: `Scrisoare de trimitere — ${source.data.recipient}`.slice(0, 255),
    bytes: new Uint8Array(pdf),
    parafa: source.data.parafa,
  });
  if (!archived.ok) return { ok: false, message: archived.error.message };

  const marked = await markReferralIssued(ctx, {
    referralId: params.referralId,
    documentId: archived.document.documentId,
    deliveredVia: "printed",
    signatureId: archived.document.signatureId,
  });
  if (!marked.ok) {
    return { ok: false, message: "Scrisoarea nu a putut fi marcată ca emisă." };
  }
  return { ok: true, documentId: archived.document.documentId };
}
