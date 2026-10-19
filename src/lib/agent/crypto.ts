import { X509Certificate, createHash, createPublicKey, randomInt, verify } from "node:crypto";

// Pure crypto helpers for the agent protocol (docs/cnas-agent-protocol.md).
// No DB, no env: everything here is unit-tested directly.

// ── Pairing codes (§1) ────────────────────────────────────────────────────
// No 0/O, 1/I/L: the code is read off one screen and typed on another.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function generatePairingCode(): string {
  let code = "";
  for (let i = 0; i < 8; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

/** "abcd-efgh " → "ABCDEFGH"; null if it cannot be a code. */
export function normalisePairingCode(input: string): string | null {
  const code = input.replace(/[\s-]/g, "").toUpperCase();
  if (code.length !== 8) return null;
  for (const ch of code) if (!ALPHABET.includes(ch)) return null;
  return code;
}

export function displayPairingCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

// ── Device identity: Ed25519 (§1, §2) ─────────────────────────────────────
// SPKI header for a raw 32-byte Ed25519 key (RFC 8410).
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function isEd25519PublicKey(b64: string): boolean {
  try {
    return Buffer.from(b64, "base64").length === 32;
  } catch {
    return false;
  }
}

export function sessionMessage(deviceId: string, ts: number, nonce: string): string {
  return `nm-agent-session\n${deviceId}\n${ts}\n${nonce}`;
}

export function verifyEd25519(publicKeyB64: string, message: string, signatureB64: string): boolean {
  try {
    const raw = Buffer.from(publicKeyB64, "base64");
    if (raw.length !== 32) return false;
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
      format: "der",
      type: "spki",
    });
    return verify(null, Buffer.from(message, "utf8"), key, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}

// ── Certificates (§3, §5 prove) ───────────────────────────────────────────

export type ParsedCertificate = {
  thumbprint: string;
  derB64: string;
  subject: string;
  subjectCn: string | null;
  issuer: string;
  issuerCn: string | null;
  serial: string;
  validFrom: Date;
  validTo: Date;
};

function cn(dn: string): string | null {
  const m = dn.match(/(?:^|\n)CN=([^\n]+)/);
  return m ? m[1].trim() : null;
}

/** Parse a base64 DER certificate. Throws on garbage. */
export function parseCertificate(derB64: string): ParsedCertificate {
  const der = Buffer.from(derB64, "base64");
  const cert = new X509Certificate(der);
  return {
    thumbprint: sha256Hex(der),
    derB64: der.toString("base64"),
    subject: cert.subject,
    subjectCn: cn(cert.subject),
    issuer: cert.issuer,
    issuerCn: cn(cert.issuer),
    serial: cert.serialNumber,
    validFrom: new Date(cert.validFrom),
    validTo: new Date(cert.validTo),
  };
}

export function proofMessage(jobId: string, challenge: string): string {
  return `nm-cert-proof\n${jobId}\n${challenge}`;
}

/**
 * Does `signatureB64` prove possession of the key behind `derB64`?
 * RSA PKCS#1 v1.5 or ECDSA (DER), both over SHA-256 (§5 prove).
 */
export function verifyProof(
  derB64: string,
  jobId: string,
  challenge: string,
  signatureB64: string,
): boolean {
  try {
    const cert = new X509Certificate(Buffer.from(derB64, "base64"));
    return verify(
      "sha256",
      Buffer.from(proofMessage(jobId, challenge), "utf8"),
      cert.publicKey,
      Buffer.from(signatureB64, "base64"),
    );
  } catch {
    return false;
  }
}

/** Best-effort provider from the issuer DN, for display and support only. */
export function providerFromIssuer(issuer: string): string {
  const s = issuer.toLowerCase();
  if (s.includes("certsign")) return "certsign";
  if (s.includes("digisign")) return "digisign";
  if (s.includes("trans sped") || s.includes("transsped")) return "transsped";
  if (s.includes("alfasign") || s.includes("alfatrust")) return "alfasign";
  if (s.includes("certdigital")) return "certdigital";
  if (s.includes("serviciul de telecomunicatii speciale") || /\bsts\b/.test(s)) return "sts";
  return "other";
}
