// The way into the demo deployment: the real app sends a short Clerk sign-in
// ticket to /demo/intra in the URL fragment (never to a server log).
//   t  the ticket
//   p  "1": a prospect's browser (src/lib/demo/prospect-cookie.ts)
//   w  "1": the first open of the prospect's link, so the demo starts on
//      Documentație (Bun venit) even in a browser that has seen the demo
//      before. New browsers get the same welcome from src/proxy.ts.
//   o  the cabinet to open, when present

export const DEMO_WELCOME_PATH = "/documentatie";
const DEMO_HOME_PATH = "/dashboard";

export function demoEntryUrl(base: string, ticket: string, opts: { prospect?: boolean; firstOpen?: boolean }): string {
  const hash = new URLSearchParams({ t: ticket });
  if (opts.prospect) hash.set("p", "1");
  if (opts.prospect && opts.firstOpen) hash.set("w", "1");
  return `${base}/demo/intra#${hash.toString()}`;
}

/** Where /demo/intra sends the visitor once signed in. */
export function demoLandingPath(hash: URLSearchParams): string {
  return hash.get("w") === "1" ? DEMO_WELCOME_PATH : DEMO_HOME_PATH;
}
