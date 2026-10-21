import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import sharp from "sharp";

import type { Box, Shot } from "../../src/lib/docs/annotations";

import { DEMO_PERSONA_FOR } from "./ecrane/types";
import { DEFAULT_VIEWPORT, type Persona, type ShotDef } from "./shots";

// The capture engine shared by docs:capture, docs:check and docs:update.
// Opens the app as a persona (a saved sign-in, see login.ts), freezes time
// and motion, brings each shot into its documented state, records the target
// boxes and takes the picture — once per theme.

// Run from the repository root (npm run docs:*).
export const ROOT = process.cwd();
export const IMG_DIR = join(ROOT, "public", "docs", "img");
export const REGISTRY = join(ROOT, "src", "lib", "docs", "shots.generated.ts");
export const AUTH_DIR = join(ROOT, ".auth", "docs");
export const APP_URL = (process.env.DOCS_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
// Client-side clock for every capture: identical relative times ("în 20 min")
// run to run. Server-rendered data follows the demo seed, which places
// appointments relative to the real now; masks cover what still moves.
export const FROZEN_TIME = process.env.DOCS_FROZEN_TIME;

// Cabinet shots run in the demo app (DEMO_MODE=1): one signed-in staff
// session, and the persona is picked per shot with the demo persona cookie.
// Platform shots run with their own session (docs/plans/documentatie-capturi.md).
export type Session = "demo" | "platforma";
export const sessionFor = (persona: Persona): Session =>
  persona === "platforma" ? "platforma" : "demo";
export const authFile = (session: Session) => join(AUTH_DIR, `${session}.json`);

// Demo-only chrome (e.g. the "Configurator demo" menu item) carries
// data-doc-hide and never appears in a picture.
const CAPTURE_CSS =
  "*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}" +
  "[data-doc-hide]{display:none!important}" +
  // Dev-only overlays (Next.js dev indicator, Inngest, React Query…).
  "nextjs-portal{display:none!important}";

export type Captured = {
  def: ShotDef;
  theme: "light" | "dark";
  png: Buffer;
  width: number;
  height: number;
  targets: Record<string, Box>;
  masks: Box[];
};

export class FlowError extends Error {
  constructor(
    public shotId: string,
    message: string,
  ) {
    super(`[${shotId}] ${message}`);
  }
}

function selectorFor(target: string): string {
  return target.startsWith("data-doc:") ? `[data-doc="${target.slice(9)}"]` : target;
}

async function contextFor(browser: Browser, def: ShotDef, theme: "light" | "dark") {
  const session = sessionFor(def.persona);
  const file = authFile(session);
  if (!def.signedOut && !existsSync(file)) {
    throw new Error(`Lipsește autentificarea „${session}”. Rulați: npm run docs:auth ${session}`);
  }
  const viewport = def.viewport ?? DEFAULT_VIEWPORT;
  const context = await browser.newContext({
    storageState: def.signedOut ? undefined : file,
    viewport,
    deviceScaleFactor: 2,
    reducedMotion: "reduce",
    colorScheme: theme,
    locale: "ro-RO",
    timezoneId: "Europe/Bucharest",
    permissions: ["microphone"],
    extraHTTPHeaders: process.env.VERCEL_AUTOMATION_BYPASS_SECRET
      ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET }
      : undefined,
  });
  if (def.persona !== "platforma") {
    const url = APP_URL;
    await context.addCookies([
      { name: "nm_demo_persona", value: DEMO_PERSONA_FOR[def.persona], url },
      // Past the demo's first-visit redirect to Documentație (src/proxy.ts).
      { name: "nm_demo_welcomed", value: "1", url },
    ]);
  }
  // The app's theme store (src/components/theme-provider.tsx).
  await context.addInitScript((t) => {
    try {
      localStorage.setItem("nm-theme", t);
    } catch {}
  }, theme);
  return { context, viewport };
}

const ASSISTANT_BUTTON_CSS =
  'button.fixed[aria-label^="Deschide o conversație cu"]{display:none!important}';

async function settle(page: Page, def?: ShotDef) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  // No caret blink, no transitions mid-flight.
  await page.addStyleTag({ content: CAPTURE_CSS + (def?.showAssistant ? "" : ASSISTANT_BUTTON_CSS) });
  await page.waitForTimeout(300);
}

export async function captureShot(
  browser: Browser,
  def: ShotDef,
  theme: "light" | "dark",
): Promise<Captured> {
  const { context, viewport } = await contextFor(browser, def, theme);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    if (FROZEN_TIME) await page.clock.setFixedTime(new Date(FROZEN_TIME));
    const response = await page.goto(APP_URL + def.route, { waitUntil: "domcontentloaded" });
    if (!response || response.status() >= 400) {
      throw new FlowError(def.id, `pagina ${def.route} a răspuns ${response?.status() ?? "fără răspuns"}`);
    }
    if (!def.signedOut && new URL(page.url()).pathname.startsWith("/sign-in")) {
      const session = sessionFor(def.persona);
      throw new Error(`Autentificarea „${session}” a expirat. Rulați: npm run docs:auth ${session}`);
    }
    await settle(page, def);
    if (def.setup) {
      try {
        await def.setup(page);
      } catch (err) {
        throw new FlowError(def.id, `pașii documentați nu mai funcționează: ${(err as Error).message.split("\n")[0]}`);
      }
      await settle(page, def);
    }

    // The picture's frame: the whole window, or the clipTo element plus a
    // margin. Every box below is relative to it.
    let frame = { x: 0, y: 0, width: viewport.width, height: viewport.height };
    if (def.clipTo) {
      const box = await page.locator(selectorFor(def.clipTo)).first().boundingBox();
      if (!box) throw new FlowError(def.id, `elementul de încadrare (${def.clipTo}) nu mai este vizibil`);
      const m = 24;
      const x = Math.max(0, Math.floor(box.x - m));
      const y = Math.max(0, Math.floor(box.y - m));
      frame = {
        x,
        y,
        width: Math.min(viewport.width, Math.ceil(box.x + box.width + m)) - x,
        height: Math.min(viewport.height, Math.ceil(box.y + box.height + m)) - y,
      };
    }
    const local = (b: { x: number; y: number; width: number; height: number }) =>
      round({ ...b, x: b.x - frame.x, y: b.y - frame.y });

    const targets: Record<string, Box> = {};
    for (const [name, target] of Object.entries(def.targets)) {
      const loc = page.locator(selectorFor(target)).first();
      const visible = await loc.isVisible().catch(() => false);
      const box = visible ? await loc.boundingBox() : null;
      if (!box) throw new FlowError(def.id, `ținta „${name}” (${target}) nu mai este vizibilă`);
      targets[name] = local(box);
    }
    const masks: Box[] = [];
    for (const m of def.mask ?? []) {
      for (const loc of await page.locator(selectorFor(m)).all()) {
        const box = await loc.boundingBox();
        if (box) masks.push(local(box));
      }
    }
    const png = await page.screenshot({ type: "png", clip: def.clipTo ? frame : undefined });
    return { def, theme, png, width: frame.width, height: frame.height, targets, masks };
  } finally {
    await context.close();
  }
}

const round = (b: { x: number; y: number; width: number; height: number }): Box => ({
  x: Math.round(b.x),
  y: Math.round(b.y),
  w: Math.round(b.width),
  h: Math.round(b.height),
});

export const imagePath = (id: string, theme: "light" | "dark", dir = IMG_DIR) =>
  join(dir, `${id}.${theme}.webp`);

export async function writeImage(c: Captured, dir = IMG_DIR) {
  const file = imagePath(c.def.id, c.theme, dir);
  mkdirSync(dirname(file), { recursive: true });
  await sharp(c.png).webp({ quality: 88 }).toFile(file);
  return file;
}

// shots.generated.ts — read, merge, write. Entries for shots not captured in
// this run are kept as they are.
export function readRegistry(): Record<string, Shot> {
  if (!existsSync(REGISTRY)) return {};
  const src = readFileSync(REGISTRY, "utf8");
  const json = src.match(/export const SHOTS: Record<string, Shot> = ([\s\S]*);\s*$/)?.[1];
  return json ? (JSON.parse(json) as Record<string, Shot>) : {};
}

export function writeRegistry(shots: Record<string, Shot>) {
  const sorted = Object.fromEntries(Object.entries(shots).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(
    REGISTRY,
    `// GENERATED by scripts/docs/capture.ts — do not edit by hand.
// Each entry: a captured app screen and its target boxes (CSS pixels of the
// capture viewport). Images: public/docs/img/<id>.<theme>.webp
import type { Shot } from "./annotations";

export const SHOTS: Record<string, Shot> = ${JSON.stringify(sorted, null, 2)};
`,
  );
}

// A fake microphone (silence + tone) so recording screens can be captured;
// permission is granted per context.
export function launch(): Promise<Browser> {
  return chromium.launch({
    headless: process.env.DOCS_HEADED !== "1",
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
}

export type { BrowserContext };
