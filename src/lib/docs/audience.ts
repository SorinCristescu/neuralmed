import type * as PageTree from "fumadocs-core/page-tree";

// Documentație (docs/plans/documentatie.md §4): who may read which page.
//
// A page declares the audiences it is written for (frontmatter `audience`);
// a folder can declare one for everything inside it (meta.json `audience`).
// The nearest declaration wins, and no declaration means everyone. A reader
// sees a page when they belong to at least one of its audiences. Hiding is
// what the reader is shown — none of this is access control over data, which
// stays RLS; the docs only explain the app.

export const DOC_AUDIENCES = [
  "all",
  "medic",
  "asistent",
  "receptie",
  "admin",
  "platforma",
] as const;
export type DocAudience = (typeof DOC_AUDIENCES)[number];

export const AUDIENCE_LABEL: Record<DocAudience, string> = {
  all: "Toți utilizatorii",
  medic: "Medic",
  asistent: "Asistent",
  receptie: "Recepție",
  admin: "Administrator cabinet",
  platforma: "Echipa platformei",
};

type MemberLike = {
  isAdmin: boolean;
  clinicalRole: "physician" | "assistant" | "receptionist" | "none";
};

// A cabinet member's audiences: the union of what they are, the same rule the
// sidebar follows (an owner-physician sees the admin pages and the clinical
// ones).
export function audiencesForMember(m: MemberLike): Set<DocAudience> {
  const out = new Set<DocAudience>(["all"]);
  if (m.isAdmin) out.add("admin");
  if (m.clinicalRole === "physician") out.add("medic");
  if (m.clinicalRole === "assistant") out.add("asistent");
  if (m.clinicalRole === "receptionist") out.add("receptie");
  return out;
}

// Platform staff support every cabinet, so they read everything.
export function audiencesForPlatform(): Set<DocAudience> {
  return new Set(DOC_AUDIENCES);
}

export function canRead(
  audience: readonly DocAudience[] | undefined,
  reader: ReadonlySet<DocAudience>,
): boolean {
  if (!audience || audience.length === 0 || audience.includes("all")) return true;
  return audience.some((a) => reader.has(a));
}

// The page tree as this reader should see it: unreadable pages dropped, then
// folders left with nothing readable (no index, no children) dropped, then
// separators that no longer head anything dropped. `readable` answers by URL.
export function filterTree(
  tree: PageTree.Root,
  readable: (url: string) => boolean,
): PageTree.Root {
  return { ...tree, children: filterNodes(tree.children, readable) };
}

function filterNodes(
  nodes: PageTree.Node[],
  readable: (url: string) => boolean,
): PageTree.Node[] {
  const kept: PageTree.Node[] = [];
  for (const node of nodes) {
    if (node.type === "page") {
      if (readable(node.url)) kept.push(node);
    } else if (node.type === "folder") {
      const index = node.index && readable(node.index.url) ? node.index : undefined;
      const children = filterNodes(node.children, readable);
      if (index || children.length > 0) kept.push({ ...node, index, children });
    } else {
      kept.push(node);
    }
  }
  // A separator survives only when a non-separator follows it.
  return kept.filter(
    (node, i) =>
      node.type !== "separator" ||
      kept.slice(i + 1).some((next) => next.type !== "separator"),
  );
}

// The audience that applies to a page: its own, else the nearest folder's.
// `folderAudience(dir)` returns a folder's declaration ("" is the root).
export function effectiveAudience(
  pagePath: string,
  pageAudience: readonly DocAudience[] | undefined,
  folderAudience: (dir: string) => readonly DocAudience[] | undefined,
): readonly DocAudience[] {
  if (pageAudience && pageAudience.length > 0) return pageAudience;
  const parts = pagePath.split("/").slice(0, -1);
  for (let i = parts.length; i >= 0; i--) {
    const declared = folderAudience(parts.slice(0, i).join("/"));
    if (declared && declared.length > 0) return declared;
  }
  return ["all"];
}
