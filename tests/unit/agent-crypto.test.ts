import { X509Certificate, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  displayPairingCode,
  generatePairingCode,
  isEd25519PublicKey,
  normalisePairingCode,
  parseCertificate,
  proofMessage,
  providerFromIssuer,
  sessionMessage,
  verifyEd25519,
  verifyProof,
} from "@/lib/agent/crypto";
import {
  bearerMatches,
  callbackSignature,
  signAgentToken,
  verifyAgentToken,
  verifyCallbackSignature,
} from "@/lib/agent/token";

// docs/cnas-agent-protocol.md — the byte-level contract between the App, the
// hub and the Go agent. If one of these strings changes, the agent breaks.

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../fixtures/agent/${name}`, import.meta.url)), "utf8");

function derB64(pem: string): string {
  return new X509Certificate(pem).raw.toString("base64");
}

describe("pairing codes", () => {
  it("are 8 unambiguous characters", () => {
    for (let i = 0; i < 50; i++) {
      const code = generatePairingCode();
      expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
      expect(normalisePairingCode(code)).toBe(code);
    }
  });

  it("accept the displayed form, any case, with spaces", () => {
    expect(normalisePairingCode(" abcd-efgh ")).toBe("ABCDEFGH");
    expect(displayPairingCode("ABCDEFGH")).toBe("ABCD-EFGH");
  });

  it("reject look-alike characters and wrong length", () => {
    expect(normalisePairingCode("ABCD-EFG0")).toBeNull();
    expect(normalisePairingCode("ABCD-EFGI")).toBeNull();
    expect(normalisePairingCode("ABCDEFG")).toBeNull();
  });
});

describe("device session signature", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(12).toString("base64");

  it("uses the exact protocol string", () => {
    expect(sessionMessage("dev-1", 1760000000000, "bm9uY2U=")).toBe(
      "nm-agent-session\ndev-1\n1760000000000\nbm9uY2U=",
    );
  });

  it("verifies a signature made with the device key", () => {
    const msg = sessionMessage("dev-1", 1, "n");
    const sig = sign(null, Buffer.from(msg), privateKey).toString("base64");
    expect(isEd25519PublicKey(raw)).toBe(true);
    expect(verifyEd25519(raw, msg, sig)).toBe(true);
    expect(verifyEd25519(raw, sessionMessage("dev-2", 1, "n"), sig)).toBe(false);
  });

  it("rejects a key that is not 32 bytes", () => {
    expect(isEd25519PublicKey(Buffer.alloc(31).toString("base64"))).toBe(false);
    expect(verifyEd25519(Buffer.alloc(31).toString("base64"), "x", "AA==")).toBe(false);
  });
});

describe("certificate proof of possession", () => {
  for (const kind of ["rsa", "ec"] as const) {
    it(`verifies a ${kind.toUpperCase()} proof and nothing else`, () => {
      const der = derB64(fixture(`test-${kind}.cert.pem`));
      const key = createPrivateKey(fixture(`test-${kind}.key.pem`));
      const msg = proofMessage("job-1", "Y2hhbGxlbmdl");
      expect(msg).toBe("nm-cert-proof\njob-1\nY2hhbGxlbmdl");
      const sig = sign("sha256", Buffer.from(msg), key).toString("base64");

      expect(verifyProof(der, "job-1", "Y2hhbGxlbmdl", sig)).toBe(true);
      // Another job id, another challenge: refused (no replay across jobs).
      expect(verifyProof(der, "job-2", "Y2hhbGxlbmdl", sig)).toBe(false);
      expect(verifyProof(der, "job-1", "b3RoZXI=", sig)).toBe(false);
    });
  }

  it("refuses a proof signed by a different key", () => {
    const der = derB64(fixture("test-rsa.cert.pem"));
    const other = createPrivateKey(fixture("test-ec.key.pem"));
    const sig = sign("sha256", Buffer.from(proofMessage("j", "c")), other).toString("base64");
    expect(verifyProof(der, "j", "c", sig)).toBe(false);
  });

  it("parses the public fields and a SHA-256 thumbprint of the DER", () => {
    const parsed = parseCertificate(derB64(fixture("test-ec.cert.pem")));
    expect(parsed.thumbprint).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.subjectCn).toBe("Dr. Test EC");
    expect(parsed.validTo.getTime()).toBeGreaterThan(parsed.validFrom.getTime());
    expect(providerFromIssuer(parsed.issuer)).toBe("certsign");
  });

  it("throws on bytes that are not a certificate", () => {
    expect(() => parseCertificate(Buffer.from("nope").toString("base64"))).toThrow();
  });
});

describe("agent token", () => {
  const secret = "s".repeat(32);

  it("round-trips and expires", () => {
    const token = signAgentToken({ sub: "d", pid: "p", exp: 2_000 }, secret);
    expect(verifyAgentToken(token, secret, 1_000)).toEqual({ sub: "d", pid: "p", exp: 2_000 });
    expect(verifyAgentToken(token, secret, 2_000)).toBeNull();
  });

  it("refuses a tampered or foreign token", () => {
    const token = signAgentToken({ sub: "d", pid: "p", exp: 2_000 }, secret);
    const forged =
      Buffer.from(JSON.stringify({ sub: "other", pid: "p", exp: 2_000 })).toString("base64url") +
      "." +
      token.split(".")[1];
    expect(verifyAgentToken(forged, secret, 1_000)).toBeNull();
    expect(verifyAgentToken(token, "x".repeat(32), 1_000)).toBeNull();
    expect(verifyAgentToken(token, "", 1_000)).toBeNull();
  });

  it("signs hub callbacks over the raw body", () => {
    const body = '{"jobId":"1"}';
    const sig = callbackSignature(secret, body);
    expect(verifyCallbackSignature(secret, body, sig)).toBe(true);
    expect(verifyCallbackSignature(secret, body + " ", sig)).toBe(false);
    expect(verifyCallbackSignature(undefined, body, sig)).toBe(false);
  });

  it("fails closed on a missing bearer secret", () => {
    expect(bearerMatches(`Bearer ${secret}`, secret)).toBe(true);
    expect(bearerMatches(`Bearer ${secret}`, undefined)).toBe(false);
    expect(bearerMatches(null, secret)).toBe(false);
  });
});
