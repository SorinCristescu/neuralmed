// Magic-byte sniffing for form-source uploads (TASK-021). The client's
// declared MIME type is untrusted; we accept only what the bytes prove:
//   PDF   → "%PDF-"                (25 50 44 46 2D)
//   DOCX  → ZIP local file header  (50 4B 03 04) — OOXML container
//   DOC   → CFBF header            (D0 CF 11 E0 A1 B1 1A E1) — legacy Word
// A .docx is indistinguishable from any other ZIP at this depth; the parse
// step (TASK-023) is the real arbiter — this gate just refuses obvious
// junk/mislabels before anything lands in the bucket.

export type SniffedType = "pdf" | "docx" | "doc";

const SIGNATURES: { type: SniffedType; bytes: number[] }[] = [
  { type: "pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { type: "docx", bytes: [0x50, 0x4b, 0x03, 0x04] },
  { type: "doc", bytes: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] },
];

export const SNIFFED_CONTENT_TYPES: Record<SniffedType, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
};

export const SNIFFED_EXTENSIONS: Record<SniffedType, string> = {
  pdf: "pdf",
  docx: "docx",
  doc: "doc",
};

export function sniffDocumentType(bytes: Uint8Array): SniffedType | null {
  for (const { type, bytes: signature } of SIGNATURES) {
    if (bytes.length < signature.length) continue;
    if (signature.every((b, i) => bytes[i] === b)) return type;
  }
  return null;
}
