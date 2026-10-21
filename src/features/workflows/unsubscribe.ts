import { createHmac, timingSafeEqual } from "node:crypto";

// Unsubscribe links in marketing e-mail from Automatizări
// (docs/plans/automatizari.md, step 16). The token is the address and the
// list, signed with WORKFLOW_SECRET: it cannot be forged to unsubscribe
// someone else, and nothing has to be stored to honour it.

export const UNSUBSCRIBE_LISTS = ["newsletter", "cold"] as const;
export type UnsubscribeList = (typeof UNSUBSCRIBE_LISTS)[number];

const sign = (payload: string, secret: string) =>
  createHmac("sha256", secret).update(`unsub:${payload}`).digest("base64url").slice(0, 32);

export function unsubscribeToken(email: string, list: UnsubscribeList, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ e: email.trim().toLowerCase(), l: list })).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function readUnsubscribeToken(
  token: string,
  secret: string,
): { email: string; list: UnsubscribeList } | null {
  const [payload, sig, ...rest] = token.split(".");
  if (!payload || !sig || rest.length) return null;
  const want = Buffer.from(sign(payload, secret));
  const got = Buffer.from(sig);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const { e, l } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { e?: unknown; l?: unknown };
    if (typeof e !== "string" || !(UNSUBSCRIBE_LISTS as readonly string[]).includes(String(l))) return null;
    return { email: e, list: l as UnsubscribeList };
  } catch {
    return null;
  }
}
