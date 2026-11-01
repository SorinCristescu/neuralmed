import Link from "next/link";
import { notFound } from "next/navigation";
import { findNeighbour } from "fumadocs-core/page-tree";

import { AUDIENCE_LABEL, filterTree } from "@/lib/docs/audience";
import { docsReader, readableUrl } from "@/lib/docs/reader";
import { docsHomeSlug } from "@/lib/docs/deployment";
import { DOCS_BASE_URL, pageAudience, source } from "@/lib/docs/source";

import { DocsMobileNav, DocsSidebar } from "./DocsNav";
import { DocsToc } from "./DocsToc";
import { docsMdxComponents } from "./mdx-components";
import { Hint } from "@/components/ui/hint";

// The reader's filtered tree, for /documentatie in the practice shell.

async function readerTree() {
  const reader = await docsReader();
  if (!reader) notFound();
  const tree = filterTree(source.getPageTree(), readableUrl(reader));
  return { reader, tree };
}

export async function DocsShell({ children }: { children: React.ReactNode }) {
  const { tree } = await readerTree();
  return (
    <main className="flex min-h-0 flex-1 overflow-hidden">
      <DocsSidebar tree={tree} />
      <div className="min-w-0 flex-1 overflow-y-auto" data-docs-scroll>
        <div className="border-b border-border-muted px-4 py-2 lg:hidden">
          <DocsMobileNav tree={tree} />
        </div>
        {children}
      </div>
    </main>
  );
}

// The ← / → of the neighbour links: while the link is hovered (or focused
// from the keyboard) they swing back and forth toward where it goes, in
// indigo. Motion: .nm-docs-arrow-* in globals.css (still under reduced motion).
const arrowClass =
  "inline-block group-hover:text-primary group-focus-visible:text-primary";

export async function DocsPageView({ slug }: { slug?: string[] }) {
  const { reader, tree } = await readerTree();
  const page = source.getPage(docsHomeSlug(slug));
  if (!page || !readableUrl(reader)(page.url)) notFound();

  const { previous, next } = findNeighbour(tree, page.url);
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
              <Hint text={previous.description ?? "Pagina anterioară din documentație"} align="start">
                <Link href={previous.url} className="group grid gap-1 bg-background p-4 hover:bg-primary-soft">
                  <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    <span aria-hidden className={`${arrowClass} nm-docs-arrow-back`}>
                      ←
                    </span>{" "}
                    Înapoi
                  </span>
                  <span className="font-sans font-semibold text-foreground">{previous.name}</span>
                </Link>
              </Hint>
            ) : (
              <span className="hidden bg-background sm:block" />
            )}
            {next ? (
              <Hint text={next.description ?? "Pagina următoare din documentație"} align="end">
                <Link
                  href={next.url}
                  className="group grid gap-1 bg-background p-4 text-right hover:bg-primary-soft sm:col-start-2"
                >
                  <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    Mai departe{" "}
                    <span aria-hidden className={`${arrowClass} nm-docs-arrow-next`}>
                      →
                    </span>
                  </span>
                  <span className="font-sans font-semibold text-foreground">{next.name}</span>
                </Link>
              </Hint>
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
  const page = source.getPage(docsHomeSlug(slug));
  if (!page) return {};
  return { title: `${page.data.title} · Documentație`, description: page.data.description };
}
