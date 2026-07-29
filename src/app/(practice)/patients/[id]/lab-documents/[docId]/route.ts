import { z } from "zod";

import { getLabDocumentForContext } from "@/features/lab/server/documents";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Serves one uploaded lab document (0056) inline — the PDF viewer or image
// tab the "Vezi" link opens. Route handlers render no layout, so auth is
// done here: signed-in physician + the RLS-guarded metadata row. A foreign
// or unknown id resolves to null → 404, indistinguishable from absent.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; docId: string }> },
) {
  const { id: patientId, docId } = await params;
  if (
    !z.uuid().safeParse(patientId).success ||
    !z.uuid().safeParse(docId).success
  ) {
    return new Response("Not found", { status: 404 });
  }
  const ctx = await getPracticeContext().catch(() => null);
  if (!ctx || !isPhysician(ctx)) {
    return new Response("Not found", { status: 404 });
  }

  const doc = await getLabDocumentForContext(ctx, { documentId: docId }).catch(
    () => null,
  );
  // The patient segment must MATCH the row — a valid docId under the wrong
  // patient URL would otherwise serve, making links lie about whose file it is.
  if (!doc || doc.patientId !== patientId) {
    return new Response("Not found", { status: 404 });
  }

  // NO Content-Disposition and NO nosniff, deliberately: this response's one
  // job is to render INSIDE the app's viewer dialog, and both headers are
  // documented triggers for Chromium refusing to inline a PDF in an embed
  // (it falls back to a download placeholder). The filename the user sees
  // comes from the dialog title, not from this response; the content type is
  // ours (from magic bytes at upload), so there is nothing for a browser to
  // mis-sniff.
  return new Response(new Uint8Array(doc.bytes), {
    headers: {
      "Content-Type": doc.contentType,
      "Cache-Control": "private, no-store",
    },
  });
}
