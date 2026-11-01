// The pure half of `npm run docs:sync` (scripts/docs/sync.ts): which shots a
// run can check, and the summary it writes. No browser, no file system, so
// tests/unit/docs-sync.test.ts covers it.

import type { Persona } from "./ecrane/types";

export type SyncSession = "demo" | "platforma";

export const syncSessionFor = (persona: Persona): SyncSession => (persona === "platforma" ? "platforma" : "demo");

/** Shots whose session is signed in run; the rest are reported, not failed. */
export function shotsToSync<T extends { id: string; persona: Persona; planned?: boolean }>(
  defs: T[],
  signedIn: (session: SyncSession) => boolean,
): { run: T[]; skipped: T[] } {
  const run: T[] = [];
  const skipped: T[] = [];
  for (const d of defs) (signedIn(syncSessionFor(d.persona)) ? run : skipped).push(d);
  return { run, skipped };
}

export type SyncChange = {
  id: string;
  theme?: "light" | "dark";
  kind: "ux" | "ui" | "new";
  detail: string;
  pages: { file: string; url: string }[];
};

const KIND = { ux: "Flux schimbat (UX)", ui: "Aspect schimbat (UI)", new: "Captură nouă" } as const;

/**
 * The run's summary (docs-drift-report/summary.md, also the drift PR's body):
 * the screens that changed, the docs pages whose text needs a re-read, the
 * flows that broke and need a human, the shots this run could not check,
 * and the docs:lint result line (undocumented screens).
 */
export function syncSummary(input: {
  app: string;
  checked: number;
  changed: SyncChange[];
  recaptureFailed: boolean;
  skipped: { id: string; persona: Persona }[];
  lintLine: string | null;
}): string {
  const { app, checked, changed, recaptureFailed, skipped, lintLine } = input;
  const out: string[] = [];
  if (!changed.length) {
    out.push(`Documentația este la zi: ${checked} capturi verificate pe ${app}.`);
  } else {
    const screens = new Set(changed.map((c) => c.id)).size;
    out.push(`Pe ${app}, ${screens} ${screens === 1 ? "ecran documentat s-a schimbat" : "ecrane documentate s-au schimbat"}.`);
    out.push("", "| Captură | Ce s-a schimbat | Pagini de verificat |", "|---|---|---|");
    for (const c of changed) {
      const pages = c.pages.map((p) => `\`content/docs/${p.file}\``).join("<br>") || "—";
      out.push(`| \`${c.id}\`${c.theme ? ` (${c.theme})` : ""} | ${KIND[c.kind]}: ${c.detail} | ${pages} |`);
    }
    const files = [...new Map(changed.flatMap((c) => c.pages).map((p) => [p.file, p.url])).entries()];
    if (files.length) {
      out.push("", "**Textul de recitit:**");
      for (const [file, url] of files) out.push(`- [ ] \`content/docs/${file}\` (${url})`);
    }
    const ux = changed.filter((c) => c.kind === "ux");
    if (ux.length) {
      out.push(
        "",
        `**Fluxuri rupte (${ux.length}):** pașii documentați nu mai merg. Capturile lor nu s-au refăcut; textul și pașii din \`scripts/docs/ecrane\` trebuie corectate de mână.`,
      );
    }
    if (recaptureFailed) out.push("", "Recapturarea a eșuat pentru unele ecrane; vedeți jurnalul rulării.");
  }
  if (skipped.length) {
    const sessions = [...new Set(skipped.map((s) => syncSessionFor(s.persona)))].join(", ");
    out.push("", `Nu s-au verificat ${skipped.length} capturi: sesiunea ${sessions} nu e autentificată în această rulare.`);
  }
  if (lintLine) out.push("", lintLine.trim());
  return out.join("\n") + "\n";
}
