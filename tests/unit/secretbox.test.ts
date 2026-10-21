import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { open, seal, SecretBoxError, secretBoxReady } from "@/lib/crypto/secretbox";

// Stored workflow secrets (docs/plans/automatizari.md, step 14).

const k1 = randomBytes(32).toString("base64");
const k2 = randomBytes(32).toString("base64");
const env = { WORKFLOW_CREDENTIALS_KEY: k1 };

describe("secretbox", () => {
  it("round-trips, with a fresh IV every time", () => {
    const a = seal('{"value":"s3cret"}', "http_header", env);
    const b = seal('{"value":"s3cret"}', "http_header", env);
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(a.ciphertext).not.toContain("s3cret");
    expect(open(a, "http_header", env)).toBe('{"value":"s3cret"}');
  });

  it("refuses a tampered ciphertext or another context", () => {
    const sealed = seal("token", "slack_webhook", env);
    const body = Buffer.from(sealed.ciphertext, "base64");
    body[0] ^= 1;
    expect(() => open({ ...sealed, ciphertext: body.toString("base64") }, "slack_webhook", env)).toThrow(SecretBoxError);
    expect(() => open(sealed, "http_header", env)).toThrow(SecretBoxError);
  });

  it("opens values sealed before a key rotation", () => {
    const old = seal("token", "http_header", { WORKFLOW_CREDENTIALS_KEY: k1 });
    const rotated = { WORKFLOW_CREDENTIALS_KEY: k2, WORKFLOW_CREDENTIALS_OLD_KEYS: k1 };
    expect(open(old, "http_header", rotated)).toBe("token");
    expect(seal("x", "http_header", rotated).keyId).not.toBe(old.keyId);
    expect(() => open(old, "http_header", { WORKFLOW_CREDENTIALS_KEY: k2 })).toThrow(/no longer configured/);
  });

  it("needs a 32-byte key", () => {
    expect(secretBoxReady({})).toBe(false);
    expect(secretBoxReady({ WORKFLOW_CREDENTIALS_KEY: Buffer.from("short").toString("base64") })).toBe(false);
    expect(secretBoxReady(env)).toBe(true);
  });
});
