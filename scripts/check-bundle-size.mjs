// Bundle-size budget check (TASK-080, NFR Performance). Run AFTER
// `next build`: computes gzipped first-load client JS per (practice) route
// (shared rootMainFiles + the route's client-reference chunks) and fails
// the build when any route crosses the ceiling.
//
// Two numbers, deliberately distinct:
//   TARGET  (250 KB) — the PRD § NFR budget. Reported, not yet enforced:
//     the framework+auth floor (React 19 + Next runtime + Clerk) alone
//     exceeds it today, so enforcing it would just mean a permanently red
//     CI. Shrinking the floor is a product decision (tracked in the
//     roadmap's TASK-080 note), not a per-PR regression.
//   CEILING (enforced) — stops regressions: no practice route may exceed
//     it. Ratchet it DOWN as splits land; never up without a written why.
//
// Measurement caveat: the client-reference manifest lists EVERY client
// chunk a route can load, including next/dynamic lazy chunks — so this is
// an upper bound on first-paint JS (conservative for the ceiling; the
// dynamic splits on visits/[id] and forms/[id] improve real first paint
// without moving these numbers).

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const TARGET_KB = 250;
// 520 → 460 (2026-10-21): Supabase, zod and recharts moved out of the first
// load (patients/[id] 597 → 419 KB); the heaviest route is now ~440 KB.
const CEILING_KB = 460;

const NEXT_DIR = ".next";

function gzKb(path) {
  return gzipSync(readFileSync(path), { level: 6 }).length / 1024;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const manifest = JSON.parse(
  readFileSync(join(NEXT_DIR, "build-manifest.json"), "utf8"),
);
let rootKb = 0;
for (const f of manifest.rootMainFiles ?? []) {
  const p = join(NEXT_DIR, f);
  if (existsSync(p)) rootKb += gzKb(p);
}

const appDir = join(NEXT_DIR, "server", "app");
const refManifests = walk(appDir).filter(
  (p) =>
    p.includes("(practice)") && p.endsWith("page_client-reference-manifest.js"),
);

const rows = [];
for (const man of refManifests) {
  const src = readFileSync(man, "utf8");
  const chunks = [
    ...new Set(src.match(/static\/chunks\/[A-Za-z0-9_.\-[\]]+\.js/g) ?? []),
  ];
  let kb = rootKb;
  for (const c of chunks) {
    const p = join(NEXT_DIR, c);
    if (existsSync(p)) kb += gzKb(p);
  }
  const route = man
    .replace(`${NEXT_DIR}/server/app`, "")
    .replace("/page_client-reference-manifest.js", "");
  rows.push({ route, kb });
}

rows.sort((a, b) => b.kb - a.kb);
let failed = false;
console.log(
  `First-load client JS per (practice) route (gzip; root=${rootKb.toFixed(1)} KB)`,
);
console.log(`  target ${TARGET_KB} KB (NFR, reported) · ceiling ${CEILING_KB} KB (enforced)`);
for (const { route, kb } of rows) {
  const overCeiling = kb > CEILING_KB;
  const mark = overCeiling ? "✖ OVER CEILING" : kb > TARGET_KB ? "· over target" : "✓";
  if (overCeiling) failed = true;
  console.log(`  ${kb.toFixed(1).padStart(7)} KB  ${mark.padEnd(14)} ${route}`);
}

if (failed) {
  console.error(
    `\nBundle budget FAILED: route(s) above the ${CEILING_KB} KB ceiling. ` +
      "Split the heavy import (next/dynamic) or justify a ceiling change in the PR.",
  );
  process.exit(1);
}
console.log("\nBundle ceiling respected.");
