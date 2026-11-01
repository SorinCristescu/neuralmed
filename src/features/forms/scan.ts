import { draftingUserMessage } from "@/lib/ai/prompts/form-drafting";

// Importing a form from a scanned PDF (7.9). A PDF with no text layer is
// read by Claude as a document, the way lab results already are, up to a
// page limit: past it the import stops with a reason instead of a long,
// costly read. Pure, so the rules are unit-tested; the Inngest job
// (draft-form-from-upload.ts) runs them.

/** Below this many characters a PDF has no usable text layer. */
const MIN_TEXT_LENGTH = 40;

/** A clinic form is a few pages; past this a scan is refused. */
export const MAX_SCANNED_PAGES = 20;

/**
 * What the drafting step reads. A scan carries only its page count: the PDF
 * itself is downloaded again by the drafting step, so no file passes through
 * an Inngest step's output.
 */
export type DocumentSource = { kind: "text"; text: string } | { kind: "scanned"; pages: number };

type Outcome<T> = { ok: true; value: T } | { ok: false; reason: string };

export function hasReadableText(text: string): boolean {
  return text.replace(/\s+/g, " ").trim().length >= MIN_TEXT_LENGTH;
}

export function readPdf(pdf: { text: string; pages: number }): Outcome<DocumentSource> {
  if (hasReadableText(pdf.text)) return { ok: true, value: { kind: "text", text: pdf.text } };
  if (pdf.pages > MAX_SCANNED_PAGES) {
    return {
      ok: false,
      reason: `Documentul pare scanat și are ${pdf.pages} pagini; importăm documente scanate de cel mult ${MAX_SCANNED_PAGES} de pagini. Împărțiți-l sau încărcați varianta cu text.`,
    };
  }
  return { ok: true, value: { kind: "scanned", pages: pdf.pages } };
}

type DocumentBlock = {
  type: "document";
  source: { type: "base64"; media_type: "application/pdf"; data: string };
};
type TextBlock = { type: "text"; text: string };

/** The user turn the drafting model gets: the extracted text, or the scanned PDF itself. */
export function draftingContent(
  input: { kind: "text"; text: string } | { kind: "document"; base64: string },
): string | [DocumentBlock, TextBlock] {
  if (input.kind === "text") return draftingUserMessage(input.text);
  return [
    { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.base64 } },
    {
      type: "text",
      text: "Documentul încărcat este scanat (imagine, fără text). Citește-l și reconstruiește formularul ca schemă.",
    },
  ];
}
