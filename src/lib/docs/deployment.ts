// Which Documentație pages each deployment shows
// (docs/plans/documentatie-demo.md). Pure and client-safe.
//
// The demo starts with its own section (content/docs/demo: Bun venit,
// Configurator demo, Ce este simulat) and hides the pages that do not apply
// there. The main app hides the demo section.

export const DOCS_IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "1";

export const DEMO_DOCS_URL = "/documentatie/demo";

/** Pages that describe nothing a demo visitor can do. */
const HIDDEN_IN_DEMO = [
  "/documentatie/platforma",
  "/documentatie/configurare-cabinet/abonament",
  "/documentatie/configurare-cabinet/creare-cabinet",
  "/documentatie/configurare-cabinet/export-si-stergere-date",
  // The main app's "how to open the demo" page.
  "/documentatie/primii-pasi/cabinetul-demo",
];

const under = (url: string, prefix: string) => url === prefix || url.startsWith(`${prefix}/`);

export function shownInDeployment(url: string, demo: boolean = DOCS_IS_DEMO): boolean {
  if (!demo) return !under(url, DEMO_DOCS_URL);
  // The general welcome page gives way to the demo's own.
  if (url === "/documentatie") return false;
  return !HIDDEN_IN_DEMO.some((p) => under(url, p));
}

/** The page /documentatie opens: in the demo, its welcome page. */
export function docsHomeSlug(slug: string[] | undefined, demo: boolean = DOCS_IS_DEMO): string[] | undefined {
  return demo && (!slug || slug.length === 0) ? ["demo"] : slug;
}
