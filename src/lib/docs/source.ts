import { loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";
import { z } from "zod";

import { DOC_AUDIENCES, effectiveAudience, type DocAudience } from "./audience";

// Documentație content: MDX under content/docs, compiled at build time by the
// fumadocs-mdx macro (enabled for this file only, in next.config.ts).
//
// Frontmatter adds to Fumadocs' page schema:
//  - audience: who the page is for (see audience.ts); folders can set it in
//    meta.json for everything inside.
//  - routes:   the app screens the page documents — docs:lint uses it for
//    route coverage, and the drift check to name the pages a UI change hits.

const audience = z.array(z.enum(DOC_AUDIENCES)).optional();

const docs = defineDocs({
  dir: "content/docs",
  docs: {
    schema: pageSchema.extend({
      audience,
      routes: z.array(z.string()).optional(),
    }),
  },
  meta: {
    schema: metaSchema.extend({ audience }),
  },
});

export const DOCS_BASE_URL = "/documentatie";

export const source = loader({
  baseUrl: DOCS_BASE_URL,
  source: docs.toFumadocsSource(),
  plugins: [lucideIconsPlugin()],
});

export type DocsPage = NonNullable<ReturnType<typeof source.getPage>>;

function folderAudience(dir: string): readonly DocAudience[] | undefined {
  return docs.getMeta(dir ? `${dir}/meta.json` : "meta.json")?.audience;
}

// Effective audience per page URL, computed once per server instance.
let audienceByUrl: Map<string, readonly DocAudience[]> | null = null;

export function pageAudience(url: string): readonly DocAudience[] {
  if (!audienceByUrl) {
    audienceByUrl = new Map(
      source
        .getPages()
        .map((p) => [p.url, effectiveAudience(p.path, p.data.audience, folderAudience)]),
    );
  }
  return audienceByUrl.get(url) ?? ["all"];
}
