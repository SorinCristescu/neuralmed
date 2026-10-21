import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { icons } from "lucide-react";
import { parse as parseYaml } from "yaml";

import { readDocs } from "./content";
import { COVERAGE_IGNORE } from "./coverage-ignore";
import { imagePath, readRegistry, ROOT } from "./engine";
import { SHOTS } from "./shots";
import { collectWalkthroughs, renderWalkthroughs, WALKTHROUGHS_FILE } from "./walkthroughs";
import { resolveScreen } from "../../src/features/assistant/navigation/screens";

// npm run docs:lint — fast, static, no browser. Blocking in CI on every PR.
//
//  1. every <Ecran id> was captured (image + registry entry) and every tinta
//     it points at was recorded;
//  2. every on-screen label the docs quote (<Buton>, <Meniu>) still exists
//     in the app's source — a renamed button means a wrong doc;
//  3. every data-doc anchor a shot relies on still exists in the source;
//  4. route coverage: each app screen is documented by some page's
//     `routes:` frontmatter, or listed in coverage-ignore.ts (warning only,
//     --strict to fail).

const errors: string[] = [];
const warnings: string[] = [];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(tsx?|mdx?)$/.test(name) ? [full] : [];
  });
}

// The app's own source, minus the docs machinery (which quotes labels).
const appSource = sourceFiles(join(ROOT, "src"))
  .filter((f) => !f.includes(`${sep}components${sep}features${sep}docs${sep}`) && !f.includes(`${sep}lib${sep}docs${sep}`))
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");

const docs = readDocs();
const registry = readRegistry();

// 0. frontmatter is valid YAML with a title (the build fails otherwise, with
//    a far less readable error)
for (const doc of docs) {
  const src = readFileSync(join(ROOT, "content", "docs", doc.file), "utf8");
  const fm = src.match(/^---\n([\s\S]*?)\n---/)?.[1];
  if (fm === undefined) {
    errors.push(`${doc.file}: lipsește frontmatter-ul (---)`);
    continue;
  }
  try {
    const data = parseYaml(fm) as { title?: unknown } | null;
    if (!data || typeof data.title !== "string" || !data.title.trim()) errors.push(`${doc.file}: lipsește title`);
  } catch (err) {
    errors.push(`${doc.file}: frontmatter invalid — ${(err as Error).message.split("\n")[0]}`);
  }
}

// 0b. icons resolve (the tree silently drops an unknown or legacy-alias name)
function metaFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return metaFiles(full);
    return name === "meta.json" ? [full] : [];
  });
}
const iconOf = (file: string): string | undefined => {
  const src = readFileSync(file, "utf8");
  return file.endsWith(".json")
    ? (JSON.parse(src) as { icon?: string }).icon
    : src.match(/^---\n[\s\S]*?^icon:\s*["']?([\w-]+)["']?\s*$/m)?.[1];
};
for (const file of [
  ...metaFiles(join(ROOT, "content", "docs")),
  ...docs.map((d) => join(ROOT, "content", "docs", d.file)),
]) {
  const icon = iconOf(file);
  if (icon && !(icon in icons)) {
    errors.push(`${relative(ROOT, file)}: iconița „${icon}” nu există în lucide (folosiți numele actual, de ex. ChartColumn)`);
  }
}

// 1. screenshots and targets
const defs = new Map(SHOTS.map((d) => [d.id, d]));
let pending = 0;
for (const doc of docs) {
  for (const e of doc.ecrane) {
    if (!e.id) {
      errors.push(`${doc.file}: <Ecran> fără id`);
      continue;
    }
    const def = defs.get(e.id);
    if (!def) {
      errors.push(`${doc.file}: captura „${e.id}” nu este definită în scripts/docs/ecrane/`);
      continue;
    }
    for (const t of e.tinte) {
      if (!def.targets[t]) {
        errors.push(`${doc.file}: captura „${e.id}” nu are ținta „${t}” (are: ${Object.keys(def.targets).join(", ")})`);
      }
    }
    const shot = registry[e.id];
    if (!shot) {
      if (def.planned) pending++;
      else errors.push(`${doc.file}: captura „${e.id}” nu a fost făcută. Rulați npm run docs:capture ${e.id}`);
      continue;
    }
    for (const theme of shot.themes) {
      if (!existsSync(imagePath(e.id, theme))) errors.push(`${doc.file}: lipsește imaginea ${relative(ROOT, imagePath(e.id, theme))}`);
    }
    for (const t of e.tinte) {
      if (def.targets[t] && !shot.targets[t]) {
        errors.push(`${doc.file}: ținta „${t}” a capturii „${e.id}” nu a fost înregistrată — rulați npm run docs:capture ${e.id}`);
      }
    }
  }
}

// 2. quoted labels
for (const doc of docs) {
  for (const label of new Set(doc.labels)) {
    if (!appSource.includes(label)) {
      errors.push(`pagina ${doc.file} citează «${label}», care nu mai există în aplicație`);
    }
  }
}

// 2b. links between docs pages lead somewhere
const docUrls = new Set(docs.map((d) => d.url));
for (const doc of docs) {
  const src = readFileSync(join(ROOT, "content", "docs", doc.file), "utf8");
  for (const m of src.matchAll(/(?:\]\(|href=")(\/documentatie[^)"#\s]*)/g)) {
    const url = m[1].replace(/\/$/, "");
    if (!docUrls.has(url)) errors.push(`${doc.file}: linkul ${url} nu duce la nicio pagină`);
  }
}

// 3. data-doc anchors
for (const shot of SHOTS) {
  for (const [name, target] of Object.entries(shot.targets)) {
    if (!target.startsWith("data-doc:")) continue;
    const anchor = target.slice(9);
    if (!appSource.includes(`data-doc="${anchor}"`)) {
      errors.push(`captura „${shot.id}”, ținta „${name}”: data-doc="${anchor}" nu mai există în src/`);
    }
  }
}

// 3b. guided tours (<Pasi ecran> / <Pas tinta>): the generated file is
// current, every screen is a registry screen, every target an anchor in src.
const walkthroughs = collectWalkthroughs();
if (!existsSync(WALKTHROUGHS_FILE) || readFileSync(WALKTHROUGHS_FILE, "utf8") !== renderWalkthroughs(walkthroughs)) {
  errors.push("src/lib/docs/walkthroughs.generated.ts nu corespunde paginilor — rulați npm run docs:walkthroughs");
}
// Anchors written as templates (data-doc={`tab-${value}`}) cover every
// target with that prefix.
const anchorPrefixes = [...appSource.matchAll(/data-doc=\{`([a-z0-9-]+)\$\{/g)].map((m) => m[1]);
const anchorExists = (t: string) =>
  appSource.includes(`data-doc="${t}"`) ||
  new RegExp(`data-doc=\\{[^}\\n]*"${t}"`).test(appSource) ||
  anchorPrefixes.some((p) => t.startsWith(p));
const owner = { isAdmin: true, clinicalRole: "physician" as const };
for (const [slug, page] of Object.entries(walkthroughs)) {
  for (const w of page.walkthroughs) {
    if (w.screen) {
      const r = resolveScreen(owner, w.screen, w.tab ? { tab: w.tab } : {});
      if (!r.ok) errors.push(`${slug}: <Pasi ecran="${w.screen}"${w.tab ? ` tab="${w.tab}"` : ""}> — ${r.error}`);
    }
    for (const step of w.steps) {
      if (step.target && !anchorExists(step.target)) {
        errors.push(`${slug}: pasul „${step.title}” arată ținta „${step.target}”, dar data-doc="${step.target}" nu există în src/`);
      }
    }
  }
}

// 4. route coverage
const IGNORED = COVERAGE_IGNORE;
function appRoutes(group: string): string[] {
  const base = join(ROOT, "src", "app", group);
  if (!existsSync(base)) return [];
  return sourceFiles(base)
    .filter((f) => f.endsWith(`${sep}page.tsx`))
    .map((f) =>
      "/" +
      relative(base, f)
        .split(sep)
        .slice(0, -1)
        .filter((seg) => !/^\(.*\)$/.test(seg))
        .join("/"),
    )
    .map((r) => (r === "/" ? "/" : r.replace(/\/$/, "")));
}
const documented = new Set(docs.flatMap((d) => d.routes));
const matches = (route: string, pattern: string) =>
  route === pattern || (pattern.endsWith("/*") && route.startsWith(pattern.slice(0, -1)));
for (const route of [...appRoutes("(practice)"), ...appRoutes("(platform)")]) {
  if (route.includes("documentatie")) continue;
  const covered = [...documented, ...IGNORED].some((p) => matches(route, p));
  if (!covered) warnings.push(`ecranul ${route} nu este documentat (adăugați-l în \`routes:\` al unei pagini sau în coverage-ignore.ts)`);
}

for (const w of warnings) console.log(`⚠ ${w}`);
for (const e of errors) console.log(`✗ ${e}`);
const strict = process.argv.includes("--strict");
if (errors.length || (strict && warnings.length)) {
  console.log(`\ndocs:lint: ${errors.length} erori, ${warnings.length} avertismente.`);
  process.exit(1);
}
console.log(
  `\ndocs:lint: OK — ${docs.length} pagini, ${pending} capturi planificate (încă fără imagine), ${warnings.length} ecrane încă nedocumentate.`,
);
