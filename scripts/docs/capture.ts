import { captureShot, launch, readRegistry, writeImage, writeRegistry, type Captured } from "./engine";
import { pagesByShot } from "./content";
import { SHOTS, type ShotDef } from "./shots";

// npm run docs:capture [id…]  — (re)capture screenshots and their targets.
// npm run docs:update [id…]   — same; with no ids, the shots the last
//                               docs:check reported as changed.
// Writes public/docs/img/<id>.<theme>.webp and src/lib/docs/shots.generated.ts.

export type CaptureFailure = { id: string; reason: string };

// Each shot is captured on its own: a broken shot is reported and skipped,
// the others still land, and the registry is saved after every success so a
// late failure never orphans images already written.
// DOCS_DRY_DIR=<dir>: trial run — images go to <dir>, the registry is not
// touched. Lets several people fix shot definitions side by side.
const DRY_DIR = process.env.DOCS_DRY_DIR;

export async function capture(
  defs: ShotDef[],
): Promise<{ captured: Captured[]; failed: CaptureFailure[] }> {
  const browser = await launch();
  const registry = readRegistry();
  const captured: Captured[] = [];
  const failed: CaptureFailure[] = [];
  try {
    for (const def of defs) {
      const themes = def.themes ?? ["light", "dark"];
      const shots: Captured[] = [];
      try {
        for (const theme of themes) shots.push(await captureShot(browser, def, theme));
      } catch (err) {
        const reason = (err instanceof Error ? err.message : String(err)).split("\n")[0];
        failed.push({ id: def.id, reason });
        console.log(`✗ ${def.id}: ${reason}`);
        // A missing or expired sign-in fails every shot alike: stop early.
        if (/Lipsește autentificarea|a expirat/.test(reason)) break;
        continue;
      }
      for (const c of shots) await writeImage(c, DRY_DIR);
      if (DRY_DIR) {
        captured.push(...shots);
        console.log(`✓ ${def.id} (încercare: ${DRY_DIR})`);
        continue;
      }
      // Target boxes come from the light capture; layout is theme-independent.
      const first = shots[0];
      registry[def.id] = {
        width: first.width,
        height: first.height,
        targets: first.targets,
        themes: shots.map((s) => s.theme),
      };
      writeRegistry(registry);
      captured.push(...shots);
      console.log(`✓ ${def.id} (${shots.map((s) => s.theme).join(", ")})`);
    }
  } finally {
    await browser.close();
  }
  const ok = new Set(captured.map((c) => c.def.id)).size;
  console.log(`\n${ok} capturi reușite, ${failed.length} eșuate.`);
  for (const f of failed) console.log(`  ✗ ${f.id}: ${f.reason}`);
  return { captured, failed };
}

export function selectShots(ids: string[]): ShotDef[] {
  if (ids.length === 0) return SHOTS;
  const unknown = ids.filter((id) => !SHOTS.some((s) => s.id === id));
  if (unknown.length) {
    throw new Error(`Capturi necunoscute: ${unknown.join(", ")} (vezi scripts/docs/shots.ts)`);
  }
  return SHOTS.filter((s) => ids.includes(s.id));
}

async function main() {
  const args = process.argv.slice(2);
  const update = args[0] === "--update";
  let ids = update ? args.slice(1) : args;
  if (update && ids.length === 0) {
    const { readLastReport } = await import("./check");
    ids = readLastReport()?.changed.map((c) => c.id) ?? [];
    if (ids.length === 0) {
      console.log("Nicio captură de actualizat (ultimul docs:check nu a găsit diferențe).");
      return;
    }
  }
  const { captured, failed } = await capture(selectShots(ids));
  if (update) {
    const pages = pagesByShot();
    const affected = new Map<string, string>();
    for (const c of captured) {
      for (const p of pages.get(c.def.id) ?? []) affected.set(p.file, p.url);
    }
    console.log("\nCapturile au fost actualizate. Verificați textul acestor pagini:");
    for (const [file, url] of affected) console.log(`  - [ ] content/docs/${file}  (${url})`);
  }
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("capture.ts")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
