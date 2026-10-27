import { createElement } from "react";

import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { z } from "zod";

import { getPrescriptionForPdf } from "@/features/portal/server/actions";
import { PrescriptionPdf } from "@/lib/pdf/prescription";

// Prescription PDF (TASK-059, FR-025). Own-data only: the patient context
// resolves a foreign prescription id to zero rows → 404. The proxy gate
// already requires a signed-in Clerk session for /portal/*.

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) {
    return new Response("Not found", { status: 404 });
  }
  // ?pacient=<id>: a Persoană în grijă's prescription (#82); the holder's otherwise.
  const patientId = new URL(req.url).searchParams.get("pacient") ?? undefined;
  const data = await getPrescriptionForPdf(id, patientId);
  if (!data) return new Response("Not found", { status: 404 });

  const pdf = await renderToBuffer(
    createElement(PrescriptionPdf, { data }) as React.ReactElement<DocumentProps>,
  );
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="reteta-${id.slice(0, 8)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
