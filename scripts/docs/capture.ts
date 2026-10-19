import { captureShot, launch, readRegistry, writeImage, writeRegistry, type Captured } from "./engine";
import { pagesByShot } from "./content";
import { SHOTS, type ShotDef } from "./shots";

// npm run docs:capture [id…]  — (re)capture screenshots and their targets.
// npm run docs:update [id…]   — same; with no ids, the shots the last
//                               docs:check reported as changed.
// Writes public/docs/img/<id>.<theme>.webp and src/lib/docs/shots.generated.ts.

export async function capture(defs: ShotDef[]): Promise<Captured[]> {
  const browser = await launch();
  const registry = readRegistry();
  const out: Captured[] = [];
  try {
    for (const def of defs) {
      const themes = def.themes ?? ["light", "dark"];
      const shots: Captured[] = [];
      for (const theme of themes) {
        const c = await captureShot(browser, def, theme);
        await writeImage(c);
        shots.push(c);
        console.log(`✓ ${def.id} (${theme})`);
      }
      // Target boxes come from the light capture; layout is theme-independent.
      const first = shots[0];
      registry[def.id] = {
        width: first.width,
        height: first.height,
        targets: first.targets,
        themes: shots.map((s) => s.theme),
      };
      out.push(...shots);
    }
  } finally {
    await browser.close();
  }
  writeRegistry(registry);
  return out;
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
  const captured = await capture(selectShots(ids));
  if (update) {
    const pages = pagesByShot();
    const affected = new Map<string, string>();
    for (const c of captured) {
      for (const p of pages.get(c.def.id) ?? []) affected.set(p.file, p.url);
    }
    console.log("\nCapturile au fost actualizate. Verificați textul acestor pagini:");
    for (const [file, url] of affected) console.log(`  - [ ] content/docs/${file}  (${url})`);
  }
}

if (process.argv[1]?.endsWith("capture.ts")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
