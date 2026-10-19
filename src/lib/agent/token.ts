import { createHmac, timingSafeEqual } from "node:crypto";

// Agent session token (docs/cnas-agent-protocol.md §7). Shared by the App
// (issues it at /api/agent/session) and the hub (checks it on connect and on
// every renew). Opaque to the agent.
//
// Deliberately tiny instead of a JWT library: one algorithm, one key, three
// claims, so there is no "alg" header to confuse and nothing to configure.

export type AgentTokenClaims = {
  /** device id */
  sub: string;
  /** practice id */
  pid: string;
  /** expiry, unix ms */
  exp: number;
};

export const AGENT_TOKEN_TTL_MS = 90_000;

function mac(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signAgentToken(claims: AgentTokenClaims, secret: string): string {
  if (!secret) throw new Error("AGENT_JWT_SECRET is not set");
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}

/** The claims if the token is authentic and unexpired, else null. */
export function verifyAgentToken(
  token: string,
  secret: string,
  now: number = Date.now(),
): AgentTokenClaims | null {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = Buffer.from(mac(secret, body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AgentTokenClaims;
    if (typeof claims.sub !== "string" || typeof claims.pid !== "string") return null;
    if (typeof claims.exp !== "number" || claims.exp <= now) return null;
    return claims;
  } catch {
    return null;
  }
}

/** HMAC for hub → App callbacks (§6). Hex, over the raw body. */
export function callbackSignature(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function verifyCallbackSignature(
  secret: string | undefined,
  rawBody: string,
  given: string | null,
): boolean {
  if (!secret || !given) return false;
  const expected = Buffer.from(callbackSignature(secret, rawBody));
  const got = Buffer.from(given);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** Constant-time bearer check for the App → hub direction (§6). */
export function bearerMatches(header: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
