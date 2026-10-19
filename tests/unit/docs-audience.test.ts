import { describe, expect, it } from "vitest";
import type * as PageTree from "fumadocs-core/page-tree";

import {
  audiencesForMember,
  audiencesForPlatform,
  canRead,
  DOC_AUDIENCES,
  effectiveAudience,
  filterTree,
  type DocAudience,
} from "@/lib/docs/audience";

// Documentație is cut to the reader's role (docs/plans/documentatie.md §4).

const member = (isAdmin: boolean, clinicalRole: "physician" | "assistant" | "receptionist" | "none") =>
  [...audiencesForMember({ isAdmin, clinicalRole })].sort();

describe("audiencesForMember", () => {
  it("maps each role, always including everyone's pages", () => {
    expect(member(false, "receptionist")).toEqual(["all", "receptie"]);
    expect(member(false, "assistant")).toEqual(["all", "asistent"]);
    expect(member(false, "physician")).toEqual(["all", "medic"]);
    expect(member(true, "none")).toEqual(["admin", "all"]);
  });

  it("gives an owner-physician the union, like the sidebar", () => {
    expect(member(true, "physician")).toEqual(["admin", "all", "medic"]);
  });

  it("never gives a cabinet member the platform section", () => {
    for (const role of ["physician", "assistant", "receptionist", "none"] as const) {
      expect(audiencesForMember({ isAdmin: true, clinicalRole: role }).has("platforma")).toBe(false);
    }
  });

  it("platform staff read everything", () => {
    expect([...audiencesForPlatform()].sort()).toEqual([...DOC_AUDIENCES].sort());
  });
});

describe("canRead", () => {
  const reception = audiencesForMember({ isAdmin: false, clinicalRole: "receptionist" });
  it("reads undeclared and 'all' pages", () => {
    expect(canRead(undefined, reception)).toBe(true);
    expect(canRead([], reception)).toBe(true);
    expect(canRead(["all"], reception)).toBe(true);
  });
  it("reads a page when one audience matches, not otherwise", () => {
    expect(canRead(["receptie", "medic"], reception)).toBe(true);
    expect(canRead(["medic"], reception)).toBe(false);
  });
});

describe("effectiveAudience", () => {
  const folders: Record<string, DocAudience[]> = {
    consultatia: ["medic", "asistent"],
    "consultatia/avansat": ["medic"],
  };
  const folderOf = (dir: string) => folders[dir];

  it("prefers the page's own declaration", () => {
    expect(effectiveAudience("consultatia/semnarea-notei.mdx", ["medic"], folderOf)).toEqual(["medic"]);
  });
  it("falls back to the nearest folder", () => {
    expect(effectiveAudience("consultatia/inregistrarea.mdx", undefined, folderOf)).toEqual(["medic", "asistent"]);
    expect(effectiveAudience("consultatia/avansat/x.mdx", undefined, folderOf)).toEqual(["medic"]);
  });
  it("defaults to everyone", () => {
    expect(effectiveAudience("primii-pasi/autentificare.mdx", undefined, folderOf)).toEqual(["all"]);
  });
});

describe("filterTree", () => {
  const page = (url: string): PageTree.Item => ({ type: "page", name: url, url });
  const tree: PageTree.Root = {
    name: "Documentație",
    children: [
      page("/documentatie"),
      { type: "separator", name: "Cabinet" },
      {
        type: "folder",
        name: "Configurare",
        index: page("/documentatie/configurare"),
        children: [page("/documentatie/configurare/membri")],
      },
      {
        type: "folder",
        name: "Programări",
        children: [page("/documentatie/programari/confirmare"), page("/documentatie/programari/mutare")],
      },
      { type: "separator", name: "Platformă" },
      { type: "folder", name: "Platformă", children: [page("/documentatie/platforma/clienti")] },
    ],
  };
  const hidden = new Set([
    "/documentatie/configurare",
    "/documentatie/configurare/membri",
    "/documentatie/programari/mutare",
    "/documentatie/platforma/clienti",
  ]);
  const filtered = filterTree(tree, (url) => !hidden.has(url));

  it("drops unreadable pages and the folders they empty", () => {
    const names = filtered.children.map((n) => n.name);
    expect(names).toEqual(["/documentatie", "Cabinet", "Programări"]);
    const programari = filtered.children[2] as PageTree.Folder;
    expect(programari.children.map((n) => (n as PageTree.Item).url)).toEqual([
      "/documentatie/programari/confirmare",
    ]);
  });

  it("drops a separator left heading nothing", () => {
    expect(filtered.children.some((n) => n.type === "separator" && n.name === "Platformă")).toBe(false);
  });

  it("keeps a folder whose index alone is readable", () => {
    const onlyIndex = filterTree(tree, (url) => url === "/documentatie/configurare");
    const folder = onlyIndex.children.find((n) => n.type === "folder") as PageTree.Folder;
    expect(folder.name).toBe("Configurare");
    expect(folder.children).toEqual([]);
  });
});
