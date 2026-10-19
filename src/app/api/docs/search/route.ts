import { createFromSource } from "fumadocs-core/search/server";

import { DOCS_BASE_URL, source } from "@/lib/docs/source";
import {
  docsReader,
  PLATFORM_DOCS_BASE_URL,
  readableUrl,
  rebaseUrl,
  type DocsBase,
} from "@/lib/docs/reader";

// Documentație search (docs/plans/documentatie.md §7). Signed-in only, and the
// results are cut to the pages the reader's tree shows: search must never
// surface a section the tree hides. The index is built once per instance from
// the compiled MDX (Romanian tokenizer).
const search = createFromSource(source, { language: "romanian" });

// Snippets come from the MDX source: show them as plain text.
function plain(text: string): string {
  return text
    .replace(/<[^>]+>/g, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const base: DocsBase =
    params.get("base") === PLATFORM_DOCS_BASE_URL ? PLATFORM_DOCS_BASE_URL : DOCS_BASE_URL;
  const reader = await docsReader(base);
  if (!reader) return new Response("Unauthorized", { status: 401 });

  const query = params.get("query")?.trim() ?? "";
  if (query.length < 2) return Response.json([]);

  const readable = readableUrl(reader);
  const results = (await search.search(query, { limit: 60 }))
    .filter((r) => readable(r.url.split("#")[0]))
    .map((r) => ({
      ...r,
      content: plain(r.content),
      breadcrumbs: r.breadcrumbs?.map(plain),
      url: rebaseUrl(r.url, base),
    }));
  return Response.json(results);
}
