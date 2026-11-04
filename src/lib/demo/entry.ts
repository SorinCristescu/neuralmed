// The way into the demo deployment: the real app sends a short Clerk sign-in
// ticket to /demo/intra in the URL fragment (never to a server log).
//   t  the ticket
//   p  "1": a prospect's browser (src/lib/demo/prospect-cookie.ts)
//   w  "1": the first open of the prospect's link, so the demo starts on
//      Documentație (Bun venit) even in a browser that has seen the demo
//      before. New browsers get the same welcome from src/proxy.ts.
//   o  the cabinet to open, when present
//   n  where to land once signed in, when present: only a Teleconsultație's
//      page in the portal («Deschide pe telefon», #294)

export const DEMO_WELCOME_PATH = "/documentatie";
const DEMO_HOME_PATH = "/dashboard";

/** «Deschide pe telefon» (#294): the phone's ticket lives this long. */
export const DEMO_PHONE_TICKET_SECONDS = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The portal page of a Teleconsultație; null for anything that is not an appointment id. */
export function teleconsultPhonePath(appointmentId: string): string | null {
  return UUID_RE.test(appointmentId) ? `/portal/teleconsultatie/${appointmentId.toLowerCase()}` : null;
}

export function demoEntryUrl(
  base: string,
  ticket: string,
  opts: { prospect?: boolean; firstOpen?: boolean; next?: string; organization?: string },
): string {
  const hash = new URLSearchParams({ t: ticket });
  if (opts.prospect) hash.set("p", "1");
  if (opts.prospect && opts.firstOpen) hash.set("w", "1");
  if (opts.organization) hash.set("o", opts.organization);
  if (opts.next) hash.set("n", opts.next);
  return `${base}/demo/intra#${hash.toString()}`;
}

/** The `n` of the fragment when it is a Teleconsultație's portal page; null otherwise. */
export function demoNextPath(hash: URLSearchParams): string | null {
  const n = hash.get("n");
  const id = n?.match(/^\/portal\/teleconsultatie\/([^/?#]+)$/)?.[1];
  return id ? teleconsultPhonePath(id) : null;
}

/** Where /demo/intra sends the visitor once signed in. */
export function demoLandingPath(hash: URLSearchParams): string {
  return demoNextPath(hash) ?? (hash.get("w") === "1" ? DEMO_WELCOME_PATH : DEMO_HOME_PATH);
}
