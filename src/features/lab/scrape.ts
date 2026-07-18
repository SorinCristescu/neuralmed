import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";

// Lab catalogue scrapers (Synevo prices/categories, MedLife A–Z glossary).
// Both sources are server-rendered, so these run over plain fetch — usable
// from a one-off script AND the monthly Inngest cron. Each returns the number
// of tests upserted into tier1.lab_tests for its source.

const UA = "Mozilla/5.0 (NeuralMed lab catalogue sync)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function decode(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchPage(url: string, tries = 3): Promise<string | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA } });
      if (r.ok) return await r.text();
    } catch {
      /* retry */
    }
    await sleep(400);
  }
  return null;
}

// ── Synevo ─────────────────────────────────────────────────────────────────
const SYNEVO = "https://www.synevo.ro";
const SYNEVO_PRODUCT_RE =
  /<a href="(https:\/\/www\.synevo\.ro\/shop\/[^"]+)"\s+class="product-title-container">\s*<h2 class="product-title">([^<]+)<\/h2>/g;
const PRICE_RE = /([0-9]+)[.,]([0-9]{2})\s*lei/gi;

export async function scrapeSynevo(): Promise<number> {
  const shop = await fetchPage(`${SYNEVO}/shop/`);
  if (!shop) throw new Error("Synevo: could not fetch /shop/");
  const cats = [
    ...new Set(
      [...shop.matchAll(/https:\/\/www\.synevo\.ro\/categorie\/[a-z0-9/-]+\//g)].map((m) => m[0]),
    ),
  ];

  const rows = new Map<
    string,
    { name: string; slug: string; url: string; category: string; subcategory: string | null; priceCents: number | null }
  >();
  for (const catUrl of cats) {
    const html = await fetchPage(catUrl);
    if (!html) continue;
    const seg = catUrl.replace(`${SYNEVO}/categorie/`, "").replace(/\/$/, "").split("/");
    const category = seg[0] ?? "";
    const subcategory = seg[1] ?? null;
    const matches = [...html.matchAll(SYNEVO_PRODUCT_RE)];
    for (let j = 0; j < matches.length; j++) {
      const m = matches[j];
      const url = m[1];
      const name = decode(m[2]);
      const end = j + 1 < matches.length ? matches[j + 1].index! : html.length;
      const prices = [...html.slice(m.index!, end).matchAll(PRICE_RE)].map(
        (p) => Number(p[1]) * 100 + Number(p[2]),
      );
      const priceCents = prices.length ? prices[prices.length - 1] : null;
      const slug = url.replace(`${SYNEVO}/shop/`, "").replace(/\/$/, "");
      if (!rows.has(url)) rows.set(url, { name, slug, url, category, subcategory, priceCents });
    }
    await sleep(120);
  }

  for (const batch of chunk([...rows.values()], 500)) {
    const tuples = batch.map(
      (r) =>
        sql`('synevo', ${r.name}::text, ${r.slug}::text, ${r.url}::text, ${r.category}::text, ${r.subcategory}::text, ${r.priceCents}::int)`,
    );
    await db1.execute(sql`
      INSERT INTO tier1.lab_tests (source, name, slug, source_url, category, subcategory, price_cents)
      VALUES ${sql.join(tuples, sql`,`)}
      ON CONFLICT (source, source_url) DO UPDATE SET
        name = excluded.name, slug = excluded.slug, category = excluded.category,
        subcategory = excluded.subcategory, price_cents = excluded.price_cents,
        active = true, last_seen_at = NOW()
    `);
  }
  return rows.size;
}

// ── MedLife ──────────────────────────────────────────────────────────────
const MEDLIFE = "https://www.medlife.ro";
const MEDLIFE_GLOSSARY = `${MEDLIFE}/glosar-medical/analize-medicale`;
const MEDLIFE_ANALYSIS_RE =
  /<a href="(\/glosar-medical\/analize-medicale\/[a-z0-9][a-z0-9%-]+)"\s+title="([^"]+)"/gi;

export async function scrapeMedlife(): Promise<number> {
  const base = await fetchPage(MEDLIFE_GLOSSARY);
  if (!base) throw new Error("MedLife: could not fetch the glossary base page");
  const letters = [
    ...new Set(
      [...base.matchAll(/\/glosar-medical\/analize-medicale\/([a-z0-9])"/gi)].map((m) =>
        m[1].toLowerCase(),
      ),
    ),
  ];
  const letterList = letters.length ? letters : "abcdefghijklmnopqrstuvwxyz".split("");

  const rows = new Map<string, { name: string; slug: string; url: string }>();
  for (const letter of letterList) {
    const html = letter === "a" ? base : await fetchPage(`${MEDLIFE_GLOSSARY}/${letter}`);
    if (!html) continue;
    for (const m of html.matchAll(MEDLIFE_ANALYSIS_RE)) {
      const url = `${MEDLIFE}${m[1]}`;
      const name = decode(m[2]);
      const slug = m[1].replace("/glosar-medical/analize-medicale/", "");
      if (name && !rows.has(url)) rows.set(url, { name, slug, url });
    }
    await sleep(120);
  }

  for (const batch of chunk([...rows.values()], 500)) {
    const tuples = batch.map(
      (r) => sql`('medlife', ${r.name}::text, ${r.slug}::text, ${r.url}::text)`,
    );
    await db1.execute(sql`
      INSERT INTO tier1.lab_tests (source, name, slug, source_url)
      VALUES ${sql.join(tuples, sql`,`)}
      ON CONFLICT (source, source_url) DO UPDATE SET
        name = excluded.name, slug = excluded.slug, active = true, last_seen_at = NOW()
    `);
  }
  return rows.size;
}

export const LAB_SOURCES = ["synevo", "medlife"] as const;
export type LabSource = (typeof LAB_SOURCES)[number];

export function scrapeLabSource(source: LabSource): Promise<number> {
  return source === "synevo" ? scrapeSynevo() : scrapeMedlife();
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
