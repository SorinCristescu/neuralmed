import { z } from "zod";

import { getDocumentForPdf } from "@/features/portal/server/actions";

// An issued document's PDF in the portal (ticket #91): the bytes frozen when
// the cabinet issued it. Own-data only: a document that is not the
// account's Pacient's resolves to nothing → 404. The proxy already requires a
// signed-in Clerk session for /portal/*.

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  // ?pacient=<id>: a Persoană în grijă's document (#82); the holder's otherwise.
  const pacient = new URL(req.url).searchParams.get("pacient") ?? undefined;
  if (pacient !== undefined && !z.uuid().safeParse(pacient).success) return new Response("Not found", { status: 404 });
  const doc = await getDocumentForPdf(id, pacient).catch(() => null);
  if (!doc) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(doc.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="document-${id.slice(0, 8)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
