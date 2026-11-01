import { timingSafeEqual } from "node:crypto";

// The shared-secret check of server-to-server routes (the voice relay's
// turn, the demo's Suport relay). Fail closed: no secret configured, no entry.
export function bearerMatches(header: string | null, secret: string | undefined): boolean {
  if (!secret) return false;
  const given = Buffer.from((header ?? "").replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
