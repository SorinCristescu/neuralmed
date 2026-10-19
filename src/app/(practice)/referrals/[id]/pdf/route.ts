import { z } from "zod";

import { issueReferralForContext } from "@/features/documents/server/referral-issue";
import { getLabDocumentForContext } from "@/features/lab/server/documents";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Referral-letter PDF (TASK-088). Physician-owned letters only — a foreign or
// draft id resolves to zero rows → 404.
//
// Serves the ARCHIVED copy (0083): the letter is issued — rendered once,
// hashed, signature recorded — on confirmation. A letter confirmed before that
// existed is issued on its first download, so every PDF a patient holds is
// one the record can reproduce byte for byte.

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return new Response("Not found", { status: 404 });
  }
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) return new Response("Not found", { status: 404 });

  const issued = await issueReferralForContext(ctx, { referralId: id });
  if (!issued.ok) return new Response(issued.message, { status: 404 });

  const doc = await getLabDocumentForContext(ctx, { documentId: issued.documentId });
  if (!doc) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(doc.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="trimitere-${id.slice(0, 8)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
