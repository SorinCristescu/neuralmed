import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";

// Scrape the MedLife analyses glossary (A–Z letter pages, server-rendered).
// Each analysis anchor carries its name in the `title` attribute. Upsert into
// tier1.lab_tests (source='medlife'). MedLife has no categories/prices — its
// value is broad coverage (+ descriptions, a later per-detail-page pass).
//
// Run: node --env-file=.env.local --import tsx scripts/scrape-lab-medlife.ts

const BASE = "https://www.medlife.ro";
const GLOSSARY = `${BASE}/glosar-medical/analize-medicale`;
const UA = "Mozilla/5.0 (NeuralMed lab catalogue sync)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ANALYSIS_RE =
  /<a href="(\/glosar-medical\/analize-medicale\/[a-z0-9][a-z0-9%-]+)"\s+title="([^"]+)"/gi;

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

async function main() {
  const base = await fetchPage(GLOSSARY);
  if (!base) throw new Error("Could not fetch the glossary base page");
  // The alphabet nav links to single-char letter pages: /analize-medicale/<x>
  const letters = [
    ...new Set(
      [...base.matchAll(/\/glosar-medical\/analize-medicale\/([a-z0-9])"/gi)].map((m) =>
        m[1].toLowerCase(),
      ),
    ),
  ];
  console.log(`Letter pages: ${letters.join("") || "(none — using a-z)"}`);
  const letterList = letters.length ? letters : "abcdefghijklmnopqrstuvwxyz".split("");

  const rows = new Map<string, { name: string; slug: string; url: string }>();
  let failed = 0;
  for (const letter of letterList) {
    const html = letter === "a" ? base : await fetchPage(`${GLOSSARY}/${letter}`);
    if (!html) {
      failed++;
      continue;
    }
    for (const m of html.matchAll(ANALYSIS_RE)) {
      const path = m[1];
      const url = `${BASE}${path}`;
      const name = decode(m[2]);
      const slug = path.replace("/glosar-medical/analize-medicale/", "");
      if (name && !rows.has(url)) rows.set(url, { name, slug, url });
    }
    await sleep(120);
  }
  console.log(`Scraped ${rows.size} distinct analyses (${failed} letter fetches failed).`);

  const all = [...rows.values()];
  for (let i = 0; i < all.length; i += 500) {
    const batch = all.slice(i, i + 500);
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

  const [c] = (await db1.execute(sql`
    SELECT count(*)::int n FROM tier1.lab_tests WHERE source='medlife'
  `)) as unknown as { n: number }[];
  console.log(`✓ MedLife lab_tests: ${c.n} analyses.`);
  process.exit(0);
}

main().catch((e) => {
  console.error("Scrape failed:", e);
  process.exit(1);
});
