import { describe, expect, it } from "vitest";

import { shotsToSync, syncSummary } from "../../scripts/docs/sync-report";

// 7.15 (#181): docs:sync checks what it can sign in for, recaptures the drift
// and says which docs pages to re-read.

describe("shotsToSync", () => {
  it("runs the cabinet shots and skips the platform ones when only the demo session exists", () => {
    const defs = [
      { id: "a", persona: "medic" as const },
      { id: "b", persona: "platforma" as const },
      { id: "c", persona: "admin" as const },
    ];
    const { run, skipped } = shotsToSync(defs, (s) => s === "demo");
    expect(run.map((d) => d.id)).toEqual(["a", "c"]);
    expect(skipped.map((d) => d.id)).toEqual(["b"]);
  });
});

describe("syncSummary", () => {
  const base = { app: "https://demo.neuralmed.io", checked: 3, recaptureFailed: false, skipped: [], lintLine: null };

  it("says the docs are current when nothing changed", () => {
    expect(syncSummary({ ...base, changed: [] })).toContain("Documentația este la zi: 3 capturi verificate");
  });

  it("lists each changed screen and the pages to re-read once", () => {
    const page = { file: "programari/confirmare.mdx", url: "/documentatie/programari/confirmare" };
    const md = syncSummary({
      ...base,
      changed: [
        { id: "programari/azi", theme: "light", kind: "ui", detail: "2.10% din pixeli diferă", pages: [page] },
        { id: "programari/azi", theme: "dark", kind: "ui", detail: "2.00% din pixeli diferă", pages: [page] },
      ],
    });
    expect(md).toContain("1 ecran documentat s-a schimbat");
    expect(md).toContain("| `programari/azi` (light) | Aspect schimbat (UI): 2.10% din pixeli diferă |");
    expect(md.match(/- \[ \] `content\/docs\/programari\/confirmare.mdx`/g)).toHaveLength(1);
  });

  it("flags broken flows, skipped sessions and the lint line", () => {
    const md = syncSummary({
      ...base,
      changed: [{ id: "x", kind: "ux", detail: "ținta lipsește", pages: [] }],
      skipped: [{ id: "p", persona: "platforma" }],
      lintLine: "docs:lint: OK — 105 pagini, 1 capturi planificate (încă fără imagine), 3 ecrane încă nedocumentate.",
    });
    expect(md).toContain("Fluxuri rupte (1)");
    expect(md).toContain("Nu s-au verificat 1 capturi: sesiunea platforma");
    expect(md).toContain("3 ecrane încă nedocumentate");
  });
});

describe("seed-demo.ts is gone (it wrote to production)", () => {
  it("no script or npm entry runs it", async () => {
    const { existsSync, readFileSync } = await import("node:fs");
    expect(existsSync("scripts/docs/seed-demo.ts")).toBe(false);
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(pkg.scripts["docs:seed"]).toBeUndefined();
    expect(pkg.scripts["docs:sync"]).toContain("scripts/docs/sync.ts");
    expect(readFileSync(".github/workflows/docs-drift.yml", "utf8")).toContain("npm run docs:sync");
  });
});
