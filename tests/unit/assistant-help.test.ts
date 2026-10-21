import { describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";

// Help tools (docs/plans/asistent-ghid-si-navigare.md, step 7): answers come
// from the docs pages the doctor may read, a tour opens its screen first
// through the registry, and nothing outside the doctor's audience surfaces.

vi.mock("@/lib/docs/source", () => {
  const pages = [
    {
      url: "/documentatie/programari/confirmare",
      data: {
        title: "Confirmarea unei programări",
        description: "Ce faceți când o programare neconfirmată începe în curând.",
        routes: ["/appointments"],
        structuredData: {
          headings: [{ id: "pasi", content: "Pași" }],
          contents: [
            { heading: undefined, content: "Aflați cum confirmați o programare." },
            { heading: "pasi", content: "Apăsați <Buton>Confirmă</Buton>." },
          ],
        },
      },
    },
    {
      url: "/documentatie/platforma/utilizatori",
      data: { title: "Utilizatori", routes: ["/platform/users"], structuredData: { headings: [], contents: [] } },
    },
  ];
  return {
    source: {
      getPages: () => pages,
      getPage: (slug: string[]) => pages.find((p) => p.url === `/documentatie/${slug.join("/")}`),
    },
    pageAudience: (url: string) => (url.includes("platforma") ? ["platforma"] : ["all"]),
  };
});
vi.mock("fumadocs-core/search/server", () => ({
  createFromSource: () => ({
    search: async () => [
      { url: "/documentatie/platforma/utilizatori", type: "page", content: "Utilizatori" },
      { url: "/documentatie/programari/confirmare", type: "page", content: "Confirmarea unei programări" },
      { url: "/documentatie/programari/confirmare#pasi", type: "text", content: "Apăsați **Confirmă** jos în stânga." },
    ],
  }),
}));
vi.mock("@/lib/docs/walkthroughs.generated", () => ({
  WALKTHROUGHS: {
    "programari/confirmare": {
      title: "Confirmarea unei programări",
      walkthroughs: [
        {
          screen: "appointments",
          steps: [
            { title: "Deschideți", text: "Deschideți programarea.", target: "programare-neconfirmata" },
            { title: "Sunați", text: "Sunați pacientul." },
          ],
        },
      ],
    },
    "configurare-cabinet/cnas-si-semnatura": {
      title: "CNAS și semnătura",
      walkthroughs: [{ screen: "account", tab: "cnas", steps: [{ title: "S", text: "Salvați.", target: "salveaza-cnas" }] }],
    },
  },
}));

const { helpForScreen, readHelpPage, searchHelp, showHelpTour } = await import("@/features/assistant/server/tools.help");

const doctor: PracticeContext = { practiceId: "p", memberId: "m", isAdmin: false, clinicalRole: "physician" };
const owner: PracticeContext = { ...doctor, isAdmin: true };

describe("searchHelp", () => {
  it("returns readable pages only, with an excerpt and whether a tour exists", async () => {
    expect(await searchHelp(doctor, { query: "confirm programare" })).toEqual({
      results: [
        {
          slug: "programari/confirmare",
          title: "Confirmarea unei programări",
          excerpt: "Apăsați Confirmă jos în stânga.",
          hasTour: true,
        },
      ],
    });
  });
});

describe("helpForScreen", () => {
  it("finds the pages that document the current screen, within the doctor's audience", async () => {
    expect(await helpForScreen(doctor, { path: "/appointments?view=day" })).toEqual({
      pages: [
        {
          slug: "programari/confirmare",
          title: "Confirmarea unei programări",
          description: "Ce faceți când o programare neconfirmată începe în curând.",
          hasTour: true,
        },
      ],
    });
    expect(await helpForScreen(doctor, { path: "/platform/users" })).toEqual({ pages: [] });
    expect(await helpForScreen(doctor, { path: "https://evil.example" })).toEqual({ pages: [] });
  });
});

describe("readHelpPage", () => {
  it("gives the page as plain text with its tours", async () => {
    const r = await readHelpPage(doctor, { slug: "programari/confirmare" });
    expect(r).toMatchObject({
      kind: "page",
      title: "Confirmarea unei programări",
      docsHref: "/documentatie/programari/confirmare",
      tours: [{ index: 0, screen: "appointments", steps: 2 }],
    });
    expect(r.kind === "page" && r.text).toBe("Aflați cum confirmați o programare.\n\n## Pași\nApăsați Confirmă.");
  });

  it("does not exist for a page outside the doctor's audience, or a made-up slug", async () => {
    expect(await readHelpPage(doctor, { slug: "platforma/utilizatori" })).toEqual({ kind: "not_found" });
    expect(await readHelpPage(doctor, { slug: "../../etc" })).toEqual({ kind: "not_found" });
  });
});

describe("showHelpTour", () => {
  it("opens the tour's screen on the first step", async () => {
    expect(await showHelpTour(doctor, { slug: "programari/confirmare" })).toEqual({
      kind: "tour",
      title: "Confirmarea unei programări",
      docsHref: "/documentatie/programari/confirmare",
      doc: { slug: "programari/confirmare", index: 0 },
      steps: [
        { text: "Deschideți programarea.", target: "programare-neconfirmata", href: "/appointments" },
        { text: "Sunați pacientul." },
      ],
    });
  });

  it("refuses a tour whose screen the doctor cannot open", async () => {
    expect((await showHelpTour(doctor, { slug: "configurare-cabinet/cnas-si-semnatura" })).kind).toBe("refused");
    expect(await showHelpTour(owner, { slug: "configurare-cabinet/cnas-si-semnatura" })).toMatchObject({
      kind: "tour",
      steps: [{ href: "/account?tab=cnas", target: "salveaza-cnas" }],
    });
    expect((await showHelpTour(doctor, { slug: "nu/exista" })).kind).toBe("refused");
  });
});
