import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { readDocs } from "./content";
import { COVERAGE_IGNORE } from "./coverage-ignore";
import { imagePath, readRegistry, ROOT } from "./engine";
import { SHOTS } from "./shots";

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

// 1. screenshots and targets
for (const doc of docs) {
  for (const e of doc.ecrane) {
    if (!e.id) {
      errors.push(`${doc.file}: <Ecran> fără id`);
      continue;
    }
    const shot = registry[e.id];
    if (!shot) {
      errors.push(`${doc.file}: captura „${e.id}” nu există. Definiți-o în scripts/docs/shots.ts și rulați npm run docs:capture ${e.id}`);
      continue;
    }
    for (const theme of shot.themes) {
      if (!existsSync(imagePath(e.id, theme))) errors.push(`${doc.file}: lipsește imaginea ${relative(ROOT, imagePath(e.id, theme))}`);
    }
    for (const t of e.tinte) {
      if (!shot.targets[t]) {
        errors.push(`${doc.file}: captura „${e.id}” nu are ținta „${t}” (are: ${Object.keys(shot.targets).join(", ")})`);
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
console.log(`\ndocs:lint: OK — ${docs.length} pagini, ${warnings.length} ecrane încă nedocumentate.`);
