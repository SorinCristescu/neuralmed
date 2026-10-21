import "server-only";

import type { SearchAPI } from "fumadocs-core/search/server";

import { resolveScreen } from "@/features/assistant/navigation/screens";
import type { Tour } from "@/features/assistant/navigation/spotlight";
import type { PracticeContext } from "@/lib/auth/context";
import { audiencesForMember, canRead } from "@/lib/docs/audience";
import { shownInDeployment } from "@/lib/docs/deployment";
import { plainStepText, routeMatches } from "@/lib/docs/walkthrough";
import { WALKTHROUGHS } from "@/lib/docs/walkthroughs.generated";

// Help tools (docs/plans/asistent-ghid-si-navigare.md, step 7): the assistant
// answers "how do I…" from Documentație, the same pages the doctor reads,
// filtered by the same audience rule, so the two never drift apart. Docs
// text only: nothing here touches patient data. The docs source is compiled
// by Next's MDX plugin and loads on demand, like in tools.navigate.ts.

const DOCS = "/documentatie";

let docsModule: Promise<typeof import("@/lib/docs/source")> | null = null;
const docs = () => (docsModule ??= import("@/lib/docs/source"));

type Readable = (url: string) => boolean;

async function readableFor(ctx: PracticeContext): Promise<Readable> {
  const { pageAudience } = await docs();
  const reader = audiencesForMember(ctx);
  return (url) => shownInDeployment(url) && canRead(pageAudience(url), reader);
}

const slugOf = (url: string) => url.replace(/#.*$/, "").replace(new RegExp(`^${DOCS}/?`), "");

// Built once per server instance from the compiled MDX, like the docs
// search route (Romanian tokenizer).
let searchServer: Promise<SearchAPI> | null = null;

function searcher(): Promise<SearchAPI> {
  searchServer ??= Promise.all([import("fumadocs-core/search/server"), docs()]).then(([{ createFromSource }, { source }]) =>
    createFromSource(source, { language: "romanian" }),
  );
  return searchServer;
}

/** The three docs pages that best answer `query`, among those the doctor may read. */
export async function searchHelp(
  ctx: PracticeContext,
  input: { query: string },
): Promise<{ results: { slug: string; title: string; excerpt: string; hasTour: boolean }[] }> {
  const query = input.query?.trim() ?? "";
  if (query.length < 2) return { results: [] };
  const [{ source }, readable, server] = await Promise.all([docs(), readableFor(ctx), searcher()]);
  const hits = await server.search(query, { limit: 60 });
  const pages = new Map<string, { title: string; excerpt: string }>();
  for (const hit of hits) {
    const url = hit.url.replace(/#.*$/, "");
    if (!readable(url)) continue;
    const page = pages.get(url);
    const text = hit.type === "text" ? plainStepText(hit.content, 240) : "";
    if (!page) {
      if (pages.size >= 3) continue;
      const title = source.getPages().find((p) => p.url === url)?.data.title ?? plainStepText(hit.content, 80);
      pages.set(url, { title, excerpt: text });
    } else if (!page.excerpt && text) {
      page.excerpt = text;
    }
  }
  return {
    results: [...pages].map(([url, p]) => ({
      slug: slugOf(url),
      title: p.title,
      excerpt: p.excerpt,
      hasTour: Boolean(WALKTHROUGHS[slugOf(url)]),
    })),
  };
}

/** One docs page as plain text (headings and paragraphs), for the model to answer from. */
export async function readHelpPage(
  ctx: PracticeContext,
  input: { slug: string },
): Promise<
  | { kind: "page"; slug: string; title: string; docsHref: string; text: string; tours: { index: number; screen?: string; steps: number }[] }
  | { kind: "not_found" }
> {
  const slug = String(input.slug ?? "").replace(/^\/+|\/+$/g, "");
  const [{ source }, readable] = await Promise.all([docs(), readableFor(ctx)]);
  const page = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(slug) ? source.getPage(slug.split("/")) : undefined;
  if (!page || !readable(page.url)) return { kind: "not_found" };

  const { headings, contents } = page.data.structuredData;
  const headingText = new Map(headings.map((h) => [h.id, h.content]));
  const lines: string[] = [];
  let current: string | undefined;
  for (const c of contents) {
    if (c.heading !== current) {
      current = c.heading;
      if (current) lines.push(`\n## ${headingText.get(current) ?? current}`);
    }
    lines.push(plainStepText(c.content, 2000));
  }
  return {
    kind: "page",
    slug,
    title: page.data.title,
    docsHref: page.url,
    text: lines.join("\n").trim().slice(0, 8000),
    tours: (WALKTHROUGHS[slug]?.walkthroughs ?? []).map((w, index) => ({ index, screen: w.screen, steps: w.steps.length })),
  };
}

/** A page's guided tour, ready for the Spotlight: its screen opened first, every step a data-doc target. */
export async function showHelpTour(
  ctx: PracticeContext,
  input: { slug: string; index?: number },
): Promise<({ kind: "tour" } & Tour) | { kind: "refused"; error: string }> {
  const slug = String(input.slug ?? "").replace(/^\/+|\/+$/g, "");
  const entry = WALKTHROUGHS[slug];
  const walkthrough = entry?.walkthroughs[input.index ?? 0];
  if (!entry || !walkthrough) return { kind: "refused", error: "Pagina nu are un ghid pe ecran." };
  const readable = await readableFor(ctx);
  if (!readable(`${DOCS}/${slug}`)) return { kind: "refused", error: "Pagina nu are un ghid pe ecran." };

  let href: string | undefined;
  if (walkthrough.screen) {
    const screen = resolveScreen(ctx, walkthrough.screen, walkthrough.tab ? { tab: walkthrough.tab } : {});
    if (!screen.ok) return { kind: "refused", error: screen.error };
    href = screen.target.href;
  }
  return {
    kind: "tour",
    title: entry.title,
    docsHref: `${DOCS}/${slug}`,
    doc: { slug, index: input.index ?? 0 },
    steps: walkthrough.steps.map((s, i) => ({
      text: s.text,
      ...(s.target ? { target: s.target } : {}),
      ...(i === 0 && href ? { href } : {}),
    })),
  };
}

/**
 * "Ce văd aici?": the docs pages that document the screen at `path` (their
 * `routes:` frontmatter), among those the doctor may read. The model picks
 * among them with the breadcrumb, then reads one.
 */
export async function helpForScreen(
  ctx: PracticeContext,
  input: { path: string },
): Promise<{ pages: { slug: string; title: string; description: string; hasTour: boolean }[] }> {
  const path = String(input.path ?? "");
  if (!path.startsWith("/")) return { pages: [] };
  const [{ source }, readable] = await Promise.all([docs(), readableFor(ctx)]);
  return {
    pages: source
      .getPages()
      .filter((p) => readable(p.url) && (p.data.routes ?? []).some((r) => routeMatches(r, path)))
      .slice(0, 12)
      .map((p) => ({
        slug: slugOf(p.url),
        title: p.data.title,
        description: p.data.description ?? "",
        hasTour: Boolean(WALKTHROUGHS[slugOf(p.url)]),
      })),
  };
}

/**
 * One tour step's text, for the spoken narration: looked up here, never
 * taken from the client, so the voice can only ever read documentation.
 * Null when the page, tour or step does not exist for this doctor.
 */
export async function tourStepText(
  ctx: PracticeContext,
  input: { slug: string; index: number; step: number },
): Promise<string | null> {
  const step = WALKTHROUGHS[input.slug]?.walkthroughs[input.index]?.steps[input.step];
  if (!step) return null;
  const readable = await readableFor(ctx);
  return readable(`${DOCS}/${input.slug}`) ? step.text : null;
}

export const HELP_TOOL_NAMES = new Set(["searchHelp", "helpForScreen", "readHelpPage", "showHelpTour"]);

export async function executeHelpTool(
  ctx: PracticeContext,
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "searchHelp":
      return searchHelp(ctx, input as { query: string });
    case "helpForScreen":
      return helpForScreen(ctx, input as { path: string });
    case "readHelpPage":
      return readHelpPage(ctx, input as { slug: string });
    case "showHelpTour":
      return showHelpTour(ctx, input as { slug: string; index?: number });
    default:
      throw new Error(`unknown help tool: ${name}`);
  }
}
