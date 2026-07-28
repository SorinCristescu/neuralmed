import { createElement } from "react";

import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { z } from "zod";

import { canManage, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { getInvoiceForPdf } from "@/features/billing/server/invoiceViews";
import { InvoicePdf } from "@/lib/pdf/invoice";

// Invoice PDF (TASK-067). Admin sees any practice invoice; a physician only
// their own-appointment invoices — a foreign id resolves to null → 404.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return new Response("Not found", { status: 404 });
  }
  const ctx = await getPracticeContext();
  if (!canManage(ctx) && !isPhysician(ctx)) {
    return new Response("Not found", { status: 404 });
  }
  const data = await getInvoiceForPdf(
    ctx.practiceId,
    { isAdmin: canManage(ctx), physicianId: ctx.memberId },
    id,
  );
  if (!data) return new Response("Not found", { status: 404 });

  const pdf = await renderToBuffer(
    createElement(InvoicePdf, { data }) as React.ReactElement<DocumentProps>,
  );
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="factura-${data.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
