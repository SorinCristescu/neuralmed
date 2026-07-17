import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";

// Scrape the Synevo lab catalogue: discover /categorie/ pages, parse each
// page's server-rendered products (name + price + category), upsert into
// tier1.lab_tests (source='synevo'). All data is in the raw HTML, so this
// runs over plain fetch — the same shape the monthly cron will use.
//
// Run: node --env-file=.env.local --import tsx scripts/scrape-lab-synevo.ts

const BASE = "https://www.synevo.ro";
const UA = "Mozilla/5.0 (NeuralMed lab catalogue sync)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PRODUCT_RE =
  /<a href="(https:\/\/www\.synevo\.ro\/shop\/[^"]+)"\s+class="product-title-container">\s*<h2 class="product-title">([^<]+)<\/h2>/g;
const PRICE_RE = /([0-9]+)[.,]([0-9]{2})\s*lei/gi;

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

type Row = {
  name: string;
  slug: string;
  url: string;
  category: string;
  subcategory: string | null;
  priceCents: number | null;
};

async function main() {
  const shop = await fetchPage(`${BASE}/shop/`);
  if (!shop) throw new Error("Could not fetch /shop/");
  const cats = [
    ...new Set(
      [...shop.matchAll(/https:\/\/www\.synevo\.ro\/categorie\/[a-z0-9/-]+\//g)].map((m) => m[0]),
    ),
  ];
  console.log(`Discovered ${cats.length} category pages; scraping…`);

  const rows = new Map<string, Row>();
  let failed = 0;
  for (let i = 0; i < cats.length; i++) {
    const catUrl = cats[i];
    const html = await fetchPage(catUrl);
    if (!html) {
      failed++;
      continue;
    }
    const seg = catUrl.replace(`${BASE}/categorie/`, "").replace(/\/$/, "").split("/");
    const category = seg[0] ?? null;
    const subcategory = seg[1] ?? null;
    const matches = [...html.matchAll(PRODUCT_RE)];
    for (let j = 0; j < matches.length; j++) {
      const m = matches[j];
      const url = m[1];
      const name = decode(m[2]);
      const end = j + 1 < matches.length ? matches[j + 1].index! : html.length;
      const between = html.slice(m.index!, end);
      const prices = [...between.matchAll(PRICE_RE)].map(
        (p) => Number(p[1]) * 100 + Number(p[2]),
      );
      const priceCents = prices.length ? prices[prices.length - 1] : null;
      const slug = url.replace(`${BASE}/shop/`, "").replace(/\/$/, "");
      if (!rows.has(url)) rows.set(url, { name, slug, url, category: category!, subcategory, priceCents });
    }
    if (i % 20 === 0) console.log(`  …${i + 1}/${cats.length} pages, ${rows.size} tests`);
    await sleep(120);
  }
  console.log(`Scraped ${rows.size} distinct tests (${failed} page fetches failed).`);

  const all = [...rows.values()];
  for (let i = 0; i < all.length; i += 500) {
    const batch = all.slice(i, i + 500);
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

  const [c] = (await db1.execute(sql`
    SELECT count(*)::int n, count(*) FILTER (WHERE price_cents IS NOT NULL)::int priced
    FROM tier1.lab_tests WHERE source='synevo'
  `)) as unknown as { n: number; priced: number }[];
  console.log(`✓ Synevo lab_tests: ${c.n} tests (${c.priced} with price).`);
  process.exit(0);
}

main().catch((e) => {
  console.error("Scrape failed:", e);
  process.exit(1);
});
