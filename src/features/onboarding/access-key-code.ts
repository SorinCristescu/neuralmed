// What a scanned QR or a typed code means (plan Pas 6). Client-safe and pure:
// the tablet uses it to find the key in whatever the camera read, the server
// uses it again before trusting anything.
//
// Every QR the product makes carries the full link, `<APP_URL>/f/<key>`, so a
// phone camera opens the forms directly. The tablet reads the same QR and
// keeps only the key. A key is `<practiceId>.<secret>` (invitation.ts says why
// the practice travels with it).

const KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[A-Za-z0-9_-]{20,100}$/i;

/** The access key inside a scanned text, or null when it holds none. */
export function accessKeyFromScan(text: string): string | null {
  const raw = text.trim();
  if (!raw || raw.length > 500) return null;
  let candidate = raw;
  // A full link, or just its path (a deployment without APP_URL).
  if (/^https?:\/\//i.test(raw) || raw.startsWith("/")) {
    try {
      const path = new URL(raw, "https://x.invalid").pathname;
      const m = /^\/f\/([^/]+)\/?$/.exec(path);
      if (!m) return null;
      candidate = decodeURIComponent(m[1]);
    } catch {
      return null;
    }
  }
  return KEY_RE.test(candidate) ? candidate : null;
}

/** The practice a key belongs to (its prefix), before any lookup. */
export function practiceOfKey(key: string): string {
  return key.slice(0, key.indexOf("."));
}
