import { createHash } from "node:crypto";

// Schema fingerprinting — the anti-silent-corruption guard (brief §4.2).
// A renamed/reordered upstream column changes the fingerprint, the run
// aborts, and a human updates sources.ts in a reviewed PR. The parser never
// guesses a mapping.

/** trim, lowercase, strip diacritics, collapse whitespace */
export function normalizeHeader(h: string): string {
  return h
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function fingerprintHeaders(headers: string[]): string {
  const normalized = headers.map(normalizeHeader).join("|");
  return "sha256:" + createHash("sha256").update(normalized).digest("hex");
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
