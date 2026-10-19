import path from "node:path";

import { Font } from "@react-pdf/renderer";

// A font with Romanian diacritics for server-rendered PDFs. The built-in
// Helvetica is WinAnsi-only: ă, ș, ț (and â/î in some viewers) came out as
// garbage in an official document. Liberation Sans (SIL OFL 1.1, metric-
// compatible with Arial) covers Latin Extended-A/B, including the comma-below
// ș/ț Romanian uses. The files ship from src/lib/pdf/fonts and are pulled into
// every server trace by outputFileTracingIncludes in next.config.ts.

export const PDF_FONT = "LiberationSans";

let registered = false;

export function registerPdfFonts(): void {
  if (registered) return;
  const dir = path.join(process.cwd(), "src/lib/pdf/fonts");
  Font.register({
    family: PDF_FONT,
    fonts: [
      { src: path.join(dir, "LiberationSans-Regular.ttf") },
      { src: path.join(dir, "LiberationSans-Bold.ttf"), fontWeight: "bold" },
    ],
  });
  // Romanian words must not be hyphenated by the English default.
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}
