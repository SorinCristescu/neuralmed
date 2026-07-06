import { describe, expect, it } from "vitest";

import { sniffDocumentType } from "@/features/forms/sniff";

const pdf = new TextEncoder().encode("%PDF-1.7 rest of file");
const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
const doc = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);

describe("sniffDocumentType", () => {
  it("recognizes PDF, DOCX (zip) and legacy DOC (CFBF)", () => {
    expect(sniffDocumentType(pdf)).toBe("pdf");
    expect(sniffDocumentType(docx)).toBe("docx");
    expect(sniffDocumentType(doc)).toBe("doc");
  });

  it("rejects junk regardless of declared type", () => {
    expect(sniffDocumentType(new TextEncoder().encode("hello world"))).toBeNull();
    expect(sniffDocumentType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull(); // PNG
    expect(sniffDocumentType(new Uint8Array())).toBeNull();
    expect(sniffDocumentType(new Uint8Array([0x25, 0x50]))).toBeNull(); // truncated
  });
});
