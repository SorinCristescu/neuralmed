import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Authenticated encryption for stored secrets (Automatizări → Conexiuni,
// docs/plans/automatizari.md step 14): AES-256-GCM, a fresh 12-byte IV per
// seal, the auth tag appended to the ciphertext. Keys come from the
// environment, never the database:
//
//   WORKFLOW_CREDENTIALS_KEY        the current key (32 bytes, base64)
//   WORKFLOW_CREDENTIALS_OLD_KEYS   earlier keys, comma-separated, so rows
//                                   sealed before a rotation still open
//
// Each sealed value records the id of its key (a hash prefix, not the key),
// which is how a rotation finds the right one. `context` is bound in as
// additional authenticated data: a ciphertext moved to another row (another
// credential type) fails to open.

export type Sealed = { ciphertext: string; iv: string; keyId: string };

type Env = Record<string, string | undefined>;

export class SecretBoxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretBoxError";
  }
}

function parseKey(b64: string): Buffer {
  const key = Buffer.from(b64.trim(), "base64");
  if (key.length !== 32) throw new SecretBoxError("A credentials key must be 32 bytes, base64-encoded.");
  return key;
}

const keyIdOf = (key: Buffer) => createHash("sha256").update(key).digest("hex").slice(0, 12);

function keyring(env: Env) {
  const current = env.WORKFLOW_CREDENTIALS_KEY?.trim();
  if (!current) throw new SecretBoxError("WORKFLOW_CREDENTIALS_KEY is not set.");
  const keys = [current, ...(env.WORKFLOW_CREDENTIALS_OLD_KEYS ?? "").split(",")]
    .map((k) => k.trim())
    .filter(Boolean)
    .map(parseKey);
  return { current: keys[0], byId: new Map(keys.map((k) => [keyIdOf(k), k])) };
}

export function seal(plaintext: string, context: string, env: Env = process.env): Sealed {
  const { current } = keyring(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", current, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { ciphertext: body.toString("base64"), iv: iv.toString("base64"), keyId: keyIdOf(current) };
}

export function open(sealed: Sealed, context: string, env: Env = process.env): string {
  const key = keyring(env).byId.get(sealed.keyId);
  if (!key) throw new SecretBoxError("The key this secret was sealed with is no longer configured.");
  const body = Buffer.from(sealed.ciphertext, "base64");
  if (body.length < 17) throw new SecretBoxError("Corrupt secret.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(body.subarray(body.length - 16));
  try {
    return Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretBoxError("The secret was altered or sealed for something else.");
  }
}

/** True when the current key is configured and well-formed. */
export function secretBoxReady(env: Env = process.env): boolean {
  try {
    keyring(env);
    return true;
  } catch {
    return false;
  }
}
