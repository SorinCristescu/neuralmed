import { createHmac, timingSafeEqual } from "node:crypto";

// Unsubscribe links in marketing e-mail from Automatizări
// (docs/plans/automatizari.md, step 16). The token is the address and the
// list, signed with WORKFLOW_SECRET: it cannot be forged to unsubscribe
// someone else, and nothing has to be stored to honour it.
//
// The recall e-mail (#94) uses the same link with its own list, `recall`,
// and a scope: the cabinet and the Pacient it stops («practiceId:patientId»).
// The scope is inside the signed payload, so it cannot be changed either.

/** The marketing lists Automatizări may send to. */
export const UNSUBSCRIBE_LISTS = ["newsletter", "cold"] as const;
export type UnsubscribeList = (typeof UNSUBSCRIBE_LISTS)[number];
/** Every list a token may name: the marketing ones, and a cabinet's recall. */
export type TokenList = UnsubscribeList | "recall";
const TOKEN_LISTS: readonly string[] = [...UNSUBSCRIBE_LISTS, "recall"];

const sign = (payload: string, secret: string) =>
  createHmac("sha256", secret).update(`unsub:${payload}`).digest("base64url").slice(0, 32);

export function unsubscribeToken(email: string, list: TokenList, secret: string, scope?: string): string {
  const body = { e: email.trim().toLowerCase(), l: list, ...(scope ? { s: scope } : {}) };
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function readUnsubscribeToken(
  token: string,
  secret: string,
): { email: string; list: TokenList; scope?: string } | null {
  const [payload, sig, ...rest] = token.split(".");
  if (!payload || !sig || rest.length) return null;
  const want = Buffer.from(sign(payload, secret));
  const got = Buffer.from(sig);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const { e, l, s } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { e?: unknown; l?: unknown; s?: unknown };
    if (typeof e !== "string" || !TOKEN_LISTS.includes(String(l))) return null;
    // A recall token always names its cabinet and Pacient; a marketing one never does.
    if (l === "recall" ? typeof s !== "string" : s !== undefined) return null;
    return { email: e, list: l as TokenList, ...(typeof s === "string" ? { scope: s } : {}) };
  } catch {
    return null;
  }
}
