import { createElement } from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";

import { registerPdfFonts } from "@/lib/pdf/fonts";
import { FormDocumentPdf } from "@/lib/pdf/form-document";

// The form-document PDF renders with an embedded font that carries Romanian
// diacritics — the built-in Helvetica turned ș/ț/ă into garbage.

describe("FormDocumentPdf", () => {
  it("renders a Romanian document with the Liberation Sans font embedded", async () => {
    registerPdfFonts();
    const buffer = await renderToBuffer(
      createElement(FormDocumentPdf, {
        data: {
          title: "Scrisoare medicală",
          practice: { name: "Cabinet Ștefănescu", address: "Str. Țării 1, Iași", cui: "RO123", contractNumber: "C-45" },
          physician: { name: "Dr. Ana Țurcanu", specialty: "Cardiologie", parafa: "C12345" },
          patient: { name: "Ion Mărășescu", birthDate: "1980-05-05", cnp: "1800505400011" },
          consultDate: "2026-10-19",
          sections: [
            { heading: null, rows: [{ label: "Motivele prezentării", value: "Palpitații și amețeli" }] },
            { heading: "Tratament", rows: [{ label: "Tratament recomandat", value: "Bisoprolol 5 mg · 1/zi\nAspirină 75 mg" }] },
          ],
          issuedAt: "2026-10-19T10:00:00.000Z",
        },
      }) as React.ReactElement<DocumentProps>,
    );
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(buffer.toString("latin1")).toContain("LiberationSans");
  });
});
