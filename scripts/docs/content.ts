import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Reads the docs sources (content/docs/**/*.mdx) the way the checks need
// them: frontmatter routes, the screenshots each page shows, the targets it
// points at, the on-screen labels it quotes. Plain text parsing — the build
// already compiles the MDX; these are cheap cross-checks.

export const CONTENT_DIR = join(process.cwd(), "content", "docs");

export type DocFile = {
  file: string; // relative to content/docs
  url: string;
  routes: string[];
  ecrane: { id: string; tinte: string[] }[];
  labels: string[]; // <Buton>…</Buton> and each part of <Meniu>a › b</Meniu>
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return name.endsWith(".mdx") ? [full] : [];
  });
}

function frontmatterRoutes(src: string): string[] {
  const fm = src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const inline = fm.match(/^routes:\s*\[(.*)\]\s*$/m)?.[1];
  if (inline !== undefined) {
    return inline
      .split(",")
      .map((s) => s.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean);
  }
  const block = fm.match(/^routes:\s*\n((?:\s+-\s+.*\n?)+)/m)?.[1];
  return block
    ? block
        .split("\n")
        .map((l) => l.replace(/^\s+-\s+/, "").trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean)
    : [];
}

export function readDocs(): DocFile[] {
  return walk(CONTENT_DIR).map((full) => {
    const src = readFileSync(full, "utf8");
    const file = relative(CONTENT_DIR, full);
    const slug = file.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "");
    const ecrane = [...src.matchAll(/<Ecran\b([^>]*)>([\s\S]*?)<\/Ecran>|<Ecran\b([^>]*)\/>/g)].map((m) => {
      const attrs = m[1] ?? m[3] ?? "";
      const body = m[2] ?? "";
      return {
        id: attrs.match(/\bid="([^"]+)"/)?.[1] ?? "",
        tinte: [...body.matchAll(/\btinta="([^"]+)"/g)].map((t) => t[1]),
      };
    });
    const labels = [
      ...[...src.matchAll(/<Buton\b[^>]*>([^<]+)<\/Buton>/g)].map((m) => m[1].trim()),
      ...[...src.matchAll(/<Meniu\b[^>]*>([^<]+)<\/Meniu>/g)].flatMap((m) =>
        m[1].split("›").map((s) => s.trim()),
      ),
    ].filter(Boolean);
    return {
      file,
      url: "/documentatie" + (slug ? `/${slug}` : ""),
      routes: frontmatterRoutes(src),
      ecrane,
      labels,
    };
  });
}

// shot id → the docs pages that show it.
export function pagesByShot(docs = readDocs()): Map<string, DocFile[]> {
  const map = new Map<string, DocFile[]>();
  for (const doc of docs) {
    for (const e of doc.ecrane) {
      map.set(e.id, [...(map.get(e.id) ?? []), doc]);
    }
  }
  return map;
}
