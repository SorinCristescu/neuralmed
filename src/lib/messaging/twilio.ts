import { createHmac, timingSafeEqual } from "node:crypto";

// Twilio webhook auth (TASK-049). Twilio signs every webhook: HMAC-SHA1
// (keyed with the account's auth token) over the exact request URL followed
// by the POST params sorted by name, each appended as name+value; the
// base64 digest arrives in X-Twilio-Signature. node:crypto covers it — no
// SDK dependency for a 15-line check.

export function validateTwilioSignature(input: {
  url: string;
  params: Record<string, string>;
  signature: string;
  authToken: string;
}): boolean {
  const data =
    input.url +
    Object.keys(input.params)
      .sort()
      .map((key) => key + input.params[key])
      .join("");
  const expected = createHmac("sha1", input.authToken)
    .update(data, "utf8")
    .digest();
  const given = Buffer.from(input.signature, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// The URL Twilio signed is the PUBLIC one (what's configured in the Twilio
// console), not what the app server sees behind the proxy — rebuild it from
// the forwarded headers. Spoofing these headers is harmless: a wrong URL
// only makes the signature check FAIL, never pass.
export function webhookUrlFromRequest(request: {
  url: string;
  headers: Headers;
}): string {
  const url = new URL(request.url);
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    url.protocol.replace(":", "");
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host") ||
    url.host;
  return `${proto}://${host}${url.pathname}${url.search}`;
}
