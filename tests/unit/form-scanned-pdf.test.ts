import { describe, expect, it } from "vitest";

import { draftingContent, MAX_SCANNED_PAGES, readPdf } from "@/features/forms/scan";

// 7.9: a PDF with no text layer (a scan) is read by Claude as a document,
// as lab results already are, up to a page limit.

const words = "Nume și prenume pacient. Data nașterii. Semnătura pacientului.";

describe("readPdf", () => {
  it("a PDF with a text layer is drafted from its text", () => {
    expect(readPdf({ text: words, pages: 2 })).toEqual({ ok: true, value: { kind: "text", text: words } });
  });

  it("a PDF with no readable text is a scan, read as a document", () => {
    expect(readPdf({ text: "  \n ", pages: 3 })).toEqual({ ok: true, value: { kind: "scanned", pages: 3 } });
    expect(readPdf({ text: "p. 1", pages: 1 })).toEqual({ ok: true, value: { kind: "scanned", pages: 1 } });
  });

  it("a scan longer than the limit is refused with the page count and the limit", () => {
    const r = readPdf({ text: "", pages: MAX_SCANNED_PAGES + 5 });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toContain(String(MAX_SCANNED_PAGES + 5));
      expect(r.reason).toContain(String(MAX_SCANNED_PAGES));
    }
    expect(readPdf({ text: "", pages: MAX_SCANNED_PAGES }).ok).toBe(true);
  });

  it("a long PDF that has text is not limited", () => {
    expect(readPdf({ text: words, pages: 80 }).ok).toBe(true);
  });
});

describe("draftingContent", () => {
  it("text goes in as text", () => {
    const content = draftingContent({ kind: "text", text: words });
    expect(typeof content).toBe("string");
    expect(content).toContain(words);
  });

  it("a scan goes in as a PDF document block, then the instruction", () => {
    const content = draftingContent({ kind: "document", base64: "JVBERi0x" });
    expect(Array.isArray(content)).toBe(true);
    if (!Array.isArray(content)) return;
    expect(content[0]).toEqual({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: "JVBERi0x" },
    });
    expect(content[1]).toMatchObject({ type: "text" });
  });
});
