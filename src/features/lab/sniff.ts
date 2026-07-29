// Magic-byte sniffing for lab-document uploads (the Analize tab). Same
// posture as the forms sniffer (features/forms/sniff.ts): the client's
// declared MIME is untrusted — we store and later serve only what the bytes
// prove. Scope is what a lab report arrives as in practice: a PDF from the
// lab's portal, or a photo/scan (JPEG/PNG/WebP) of the printed sheet.

export type LabDocType = "pdf" | "png" | "jpg" | "webp";

const SIGNATURES: { type: LabDocType; bytes: (number | null)[] }[] = [
  { type: "pdf", bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { type: "png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: "jpg", bytes: [0xff, 0xd8, 0xff] },
  // RIFF....WEBP — bytes 4..7 are the file size, so they match anything.
  {
    type: "webp",
    bytes: [0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50],
  },
];

export const LAB_DOC_CONTENT_TYPES: Record<LabDocType, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

export const LAB_DOC_EXTENSIONS: Record<LabDocType, string> = {
  pdf: "pdf",
  png: "png",
  jpg: "jpg",
  webp: "webp",
};

export function sniffLabDocType(bytes: Uint8Array): LabDocType | null {
  for (const { type, bytes: signature } of SIGNATURES) {
    if (bytes.length < signature.length) continue;
    if (signature.every((b, i) => b === null || bytes[i] === b)) return type;
  }
  return null;
}
