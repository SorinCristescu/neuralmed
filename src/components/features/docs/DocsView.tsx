import Link from "next/link";
import { notFound } from "next/navigation";
import { findNeighbour } from "fumadocs-core/page-tree";
import type * as PageTree from "fumadocs-core/page-tree";

import { AUDIENCE_LABEL, filterTree } from "@/lib/docs/audience";
import {
  docsReader,
  readableUrl,
  rebaseUrl,
  type DocsBase,
} from "@/lib/docs/reader";
import { DOCS_BASE_URL, pageAudience, source } from "@/lib/docs/source";

import { DocsMobileNav, DocsSidebar } from "./DocsNav";
import { DocsToc } from "./DocsToc";
import { docsMdxComponents } from "./mdx-components";

// Shared by /documentatie (practice shell) and /platform/documentatie: the
// reader's filtered tree, rebased onto the URL prefix being served.

function rebaseTree(tree: PageTree.Root, base: DocsBase): PageTree.Root {
  if (base === DOCS_BASE_URL) return tree;
  const walk = (nodes: PageTree.Node[]): PageTree.Node[] =>
    nodes.map((n) => {
      if (n.type === "page") return { ...n, url: rebaseUrl(n.url, base) };
      if (n.type === "folder") {
        return {
          ...n,
          index: n.index ? { ...n.index, url: rebaseUrl(n.index.url, base) } : undefined,
          children: walk(n.children),
        };
      }
      return n;
    });
  return { ...tree, children: walk(tree.children) };
}

async function readerTree(base: DocsBase) {
  const reader = await docsReader(base);
  if (!reader) notFound();
  const tree = rebaseTree(filterTree(source.getPageTree(), readableUrl(reader)), base);
  return { reader, tree };
}

export async function DocsShell({ base, children }: { base: DocsBase; children: React.ReactNode }) {
  const { tree } = await readerTree(base);
  return (
    <main className="flex min-h-0 flex-1 overflow-hidden">
      <DocsSidebar tree={tree} basePath={base} />
      <div className="min-w-0 flex-1 overflow-y-auto" data-docs-scroll>
        <div className="border-b border-border-muted px-4 py-2 lg:hidden">
          <DocsMobileNav tree={tree} basePath={base} />
        </div>
        {children}
      </div>
    </main>
  );
}

// The ← / → of the neighbour links: they slide toward where the link goes on
// hover (and keyboard focus), in indigo; still under reduced motion.
const arrowClass =
  "inline-block transition-transform duration-200 ease-out group-hover:text-primary group-focus-visible:text-primary";

export async function DocsPageView({ base, slug }: { base: DocsBase; slug?: string[] }) {
  const { reader, tree } = await readerTree(base);
  const page = source.getPage(slug);
  if (!page || !readableUrl(reader)(page.url)) notFound();

  const url = rebaseUrl(page.url, base);
  const { previous, next } = findNeighbour(tree, url);
  const audience = pageAudience(page.url).filter((a) => a !== "all");
  const Body = page.data.body;

  return (
    <div className="mx-auto flex w-full max-w-6xl gap-10 px-4 py-8 sm:px-8">
      <article className="min-w-0 flex-1">
        <header className="grid gap-2 border-b border-border-muted pb-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Documentație</p>
          <h1 className="font-sans text-3xl font-bold tracking-tight text-foreground">
            {page.data.title}
          </h1>
          {page.data.description ? (
            <p className="text-base text-muted-foreground">{page.data.description}</p>
          ) : null}
          {audience.length > 0 ? (
            <p className="flex flex-wrap items-center gap-1.5 pt-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
              Pentru:
              {audience.map((a) => (
                <span key={a} className="border border-border-muted bg-surface-card px-1.5 py-px text-foreground">
                  {AUDIENCE_LABEL[a]}
                </span>
              ))}
            </p>
          ) : null}
        </header>

        <div className="nm-docs-prose pt-6">
          <Body
            components={docsMdxComponents(
              (href) => rebaseUrl(href, base),
              (href) => !href.startsWith(DOCS_BASE_URL) || readableUrl(reader)(href.split("#")[0]),
            )}
          />
        </div>

        {previous || next ? (
          <nav
            aria-label="Pagini vecine"
            className="mt-12 grid gap-px border border-border-muted bg-border-muted sm:grid-cols-2"
          >
            {previous ? (
              <Link href={previous.url} className="group grid gap-1 bg-background p-4 hover:bg-primary-soft">
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  <span aria-hidden className={`${arrowClass} motion-safe:group-hover:-translate-x-1.5 motion-safe:group-focus-visible:-translate-x-1.5`}>
                    ←
                  </span>{" "}
                  Înapoi
                </span>
                <span className="font-sans font-semibold text-foreground">{previous.name}</span>
              </Link>
            ) : (
              <span className="hidden bg-background sm:block" />
            )}
            {next ? (
              <Link
                href={next.url}
                className="group grid gap-1 bg-background p-4 text-right hover:bg-primary-soft sm:col-start-2"
              >
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  Mai departe{" "}
                  <span aria-hidden className={`${arrowClass} motion-safe:group-hover:translate-x-1.5 motion-safe:group-focus-visible:translate-x-1.5`}>
                    →
                  </span>
                </span>
                <span className="font-sans font-semibold text-foreground">{next.name}</span>
              </Link>
            ) : null}
          </nav>
        ) : null}
      </article>

      <aside className="hidden w-56 shrink-0 xl:block">
        <div className="sticky top-8">
          <DocsToc toc={page.data.toc} />
        </div>
      </aside>
    </div>
  );
}

export async function docsPageMetadata(slug?: string[]) {
  const page = source.getPage(slug);
  if (!page) return {};
  return { title: `${page.data.title} · Documentație`, description: page.data.description };
}
