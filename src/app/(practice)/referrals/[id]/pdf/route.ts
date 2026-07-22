import { createElement } from "react";

import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { z } from "zod";

import { getReferralForPdfForContext } from "@/features/documents/server/referral";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { ReferralPdf } from "@/lib/pdf/referral";

// Referral-letter PDF (TASK-088). Physician-owned, CONFIRMED letters only —
// a foreign or draft id resolves to zero rows → 404.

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

  const result = await getReferralForPdfForContext(ctx, { referralId: id });
  if (!result.ok) return new Response("Not found", { status: 404 });

  const pdf = await renderToBuffer(
    createElement(ReferralPdf, { data: result.data }) as React.ReactElement<DocumentProps>,
  );
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="trimitere-${id.slice(0, 8)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
