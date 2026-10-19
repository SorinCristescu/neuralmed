import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import pixelmatch from "pixelmatch";
import sharp from "sharp";

import type { Box } from "../../src/lib/docs/annotations";

import { pagesByShot } from "./content";
import { captureShot, FlowError, imagePath, launch, readRegistry, ROOT, writeImage } from "./engine";
import { selectShots } from "./capture";

// npm run docs:check [id…] — did the app change under the docs?
//
// For every shot: replay the documented steps on the live app (a broken step
// or a vanished target is a UX change), then compare the new picture with the
// committed one pixel by pixel (over the threshold is a UI change). Writes
// docs-drift-report/index.html + report.json and exits 1 on any drift, naming
// the docs pages each change touches. `npm run docs:update` then recaptures
// exactly the changed shots.

const REPORT_DIR = join(ROOT, "docs-drift-report");
const REPORT_JSON = join(REPORT_DIR, "report.json");
// Share of pixels allowed to differ (antialiasing, webp noise).
const THRESHOLD = Number(process.env.DOCS_DRIFT_THRESHOLD ?? 0.005);

type Change = {
  id: string;
  theme?: "light" | "dark";
  kind: "ux" | "ui" | "new";
  detail: string;
  diffRatio?: number;
  pages: { file: string; url: string }[];
  images?: { before: string; after: string; diff: string };
};

export type Report = { at: string; app: string; checked: number; changed: Change[] };

export function readLastReport(): Report | null {
  return existsSync(REPORT_JSON) ? (JSON.parse(readFileSync(REPORT_JSON, "utf8")) as Report) : null;
}

async function raw(input: Buffer | string, width: number, height: number) {
  return sharp(input).resize(width, height, { fit: "fill" }).ensureAlpha().raw().toBuffer();
}

function blank(buf: Buffer, width: number, boxes: Box[], scale: number) {
  for (const b of boxes) {
    for (let y = Math.floor(b.y * scale); y < Math.ceil((b.y + b.h) * scale); y++) {
      for (let x = Math.floor(b.x * scale); x < Math.ceil((b.x + b.w) * scale); x++) {
        const i = (y * width + x) * 4;
        if (i >= 0 && i + 3 < buf.length) buf.fill(0, i, i + 4);
      }
    }
  }
}

async function main() {
  const defs = selectShots(process.argv.slice(2));
  const registry = readRegistry();
  const pages = pagesByShot();
  const pagesOf = (id: string) => (pages.get(id) ?? []).map((p) => ({ file: p.file, url: p.url }));
  mkdirSync(join(REPORT_DIR, "img"), { recursive: true });

  const browser = await launch();
  const changed: Change[] = [];
  try {
    for (const def of defs) {
      const known = registry[def.id];
      // A planned shot has nothing to compare against until its first
      // capture: not drift.
      if (!known && def.planned) {
        console.log(`· ${def.id} — planificată, încă necapturată`);
        continue;
      }
      for (const theme of def.themes ?? ["light", "dark"]) {
        let c;
        try {
          c = await captureShot(browser, def, theme);
        } catch (err) {
          if (!(err instanceof FlowError)) throw err;
          changed.push({ id: def.id, theme, kind: "ux", detail: err.message, pages: pagesOf(def.id) });
          console.log(`✗ ${def.id} (${theme}) — UX: ${err.message}`);
          break; // the other theme would fail the same way
        }
        const before = imagePath(def.id, theme);
        if (!known || !existsSync(before)) {
          changed.push({ id: def.id, theme, kind: "new", detail: "captură nouă, încă necapturată", pages: pagesOf(def.id) });
          continue;
        }
        // Compare at the captured pixel size.
        const meta = await sharp(c.png).metadata();
        const W = meta.width!;
        const H = meta.height!;
        const scale = W / c.width;
        const a = await raw(before, W, H);
        const b = await raw(c.png, W, H);
        blank(a, W, c.masks, scale);
        blank(b, W, c.masks, scale);
        const diff = Buffer.alloc(W * H * 4);
        const differing = pixelmatch(a, b, diff, W, H, { threshold: 0.1 });
        const ratio = differing / (W * H);

        // Targets that moved are a change even under the pixel threshold:
        // the arrows would point at the wrong place.
        const moved = Object.entries(c.targets).filter(([name, box]) => {
          const old = known.targets[name];
          return !old || Math.abs(old.x - box.x) > 4 || Math.abs(old.y - box.y) > 4 ||
            Math.abs(old.w - box.w) > 4 || Math.abs(old.h - box.h) > 4;
        });

        if (ratio > THRESHOLD || moved.length > 0) {
          const slug = `${def.id.replace(/\//g, "__")}.${theme}`;
          const after = join(REPORT_DIR, "img", `${slug}.after.webp`);
          const diffFile = join(REPORT_DIR, "img", `${slug}.diff.png`);
          const beforeCopy = join(REPORT_DIR, "img", `${slug}.before.webp`);
          await sharp(c.png).webp({ quality: 88 }).toFile(after);
          await sharp(before).toFile(beforeCopy);
          await sharp(diff, { raw: { width: W, height: H, channels: 4 } }).png().toFile(diffFile);
          const detail = [
            ratio > THRESHOLD ? `${(ratio * 100).toFixed(2)}% din pixeli diferă` : null,
            moved.length ? `ținte mutate: ${moved.map(([n]) => n).join(", ")}` : null,
          ].filter(Boolean).join("; ");
          changed.push({
            id: def.id,
            theme,
            kind: "ui",
            detail,
            diffRatio: ratio,
            pages: pagesOf(def.id),
            images: {
              before: relative(REPORT_DIR, beforeCopy),
              after: relative(REPORT_DIR, after),
              diff: relative(REPORT_DIR, diffFile),
            },
          });
          console.log(`✗ ${def.id} (${theme}) — UI: ${detail}`);
        } else {
          console.log(`✓ ${def.id} (${theme})`);
        }
        if (process.env.DOCS_CHECK_WRITE === "1") await writeImage(c);
      }
    }
  } finally {
    await browser.close();
  }

  const report: Report = {
    at: new Date().toISOString(),
    app: process.env.DOCS_APP_URL ?? "http://localhost:3000",
    checked: defs.length,
    changed,
  };
  writeFileSync(REPORT_JSON, JSON.stringify(report, null, 2));
  writeFileSync(join(REPORT_DIR, "index.html"), html(report));
  writeFileSync(join(REPORT_DIR, "summary.md"), markdown(report));

  if (changed.length) {
    console.log(`\n${changed.length} schimbări. Raport: docs-drift-report/index.html`);
    console.log("Actualizați capturile cu: npm run docs:update");
    process.exit(1);
  }
  console.log(`\nDocumentația este la zi (${defs.length} capturi verificate).`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const KIND = { ux: "Flux schimbat (UX)", ui: "Aspect schimbat (UI)", new: "Captură nouă" } as const;

export function markdown(r: Report): string {
  if (!r.changed.length) return `Documentația este la zi (${r.checked} capturi verificate).\n`;
  const lines = [
    `Această modificare schimbă ${new Set(r.changed.map((c) => c.id)).size} ecrane din Documentație.`,
    "",
    "| Captură | Ce s-a schimbat | Pagini de verificat |",
    "|---|---|---|",
    ...r.changed.map(
      (c) =>
        `| \`${c.id}\`${c.theme ? ` (${c.theme})` : ""} | ${KIND[c.kind]}: ${c.detail} | ${
          c.pages.map((p) => `\`content/docs/${p.file}\``).join("<br>") || "—"
        } |`,
    ),
    "",
    "Actualizați capturile cu `npm run docs:update`, apoi verificați textul paginilor de mai sus.",
  ];
  return lines.join("\n") + "\n";
}

function html(r: Report): string {
  const rows = r.changed
    .map(
      (c) => `<section>
  <h2>${esc(c.id)} ${c.theme ? `<small>${c.theme}</small>` : ""}</h2>
  <p class="kind ${c.kind}">${KIND[c.kind]} — ${esc(c.detail)}</p>
  <p>Pagini afectate: ${c.pages.map((p) => `<code>content/docs/${esc(p.file)}</code>`).join(", ") || "—"}</p>
  ${
    c.images
      ? `<div class="grid"><figure><figcaption>Înainte</figcaption><img src="${c.images.before}"></figure>
  <figure><figcaption>Acum</figcaption><img src="${c.images.after}"></figure>
  <figure><figcaption>Diferențe</figcaption><img src="${c.images.diff}"></figure></div>`
      : ""
  }
</section>`,
    )
    .join("\n");
  return `<!doctype html><html lang="ro"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Documentație — schimbări în aplicație</title>
<style>
body{font:14px/1.5 ui-monospace,Menlo,monospace;margin:0;padding:24px;background:#fff;color:#000}
h1{font:700 28px/1.15 Inter,system-ui,sans-serif;letter-spacing:-.02em;margin:0 0 4px}
h2{font:700 20px Inter,system-ui,sans-serif;margin:0 0 6px}
section{border:1px solid #c5c2bd;padding:16px;margin:16px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
figure{margin:0;border:1px solid #c5c2bd}figcaption{padding:4px 8px;border-bottom:1px solid #c5c2bd;text-transform:uppercase;font-size:11px}
img{display:block;width:100%}.kind{font-weight:600}.ux{color:#e65800}.ui{color:#4a6af6}.new{color:#616060}
small{font:400 12px ui-monospace,monospace;color:#616060}
</style>
<h1>Documentație — schimbări în aplicație</h1>
<p>${esc(r.app)} · ${esc(r.at)} · ${r.checked} capturi verificate · ${r.changed.length} schimbări</p>
${rows || "<p>Nicio schimbare.</p>"}
</html>`;
}

if (process.argv[1]?.endsWith("check.ts")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  });
}
