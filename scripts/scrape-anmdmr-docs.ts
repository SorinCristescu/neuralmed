import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";

// Scrape the ANMDMR nomenclator web listing for the official document links
// (RCP/SmPC, Prospect, Ambalaj) that the "Detalii" modal exposes as data-*
// attributes — these are NOT in the downloadable Excel. Walk every listing
// page, match each row's CIM to its links, and UPDATE tier1.medicines.
//
// Run: node --env-file=.env.local --import tsx scripts/scrape-anmdmr-docs.ts

const BASE = "https://nomenclator.anm.ro/medicamente";
const UA = "Mozilla/5.0 (NeuralMed medicines sync)";
const CONCURRENCY = 10;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type DocRow = {
  cim: string;
  rcp: string | null;
  pro: string | null;
  amb: string | null;
  tip: string | null;
};

async function fetchPage(page: number, tries = 3): Promise<string | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`${BASE}?page=${page}`, { headers: { "User-Agent": UA } });
      if (res.ok) return await res.text();
    } catch {
      /* transient — retry */
    }
    await sleep(400);
  }
  return null;
}

function parsePage(html: string): DocRow[] {
  const out: DocRow[] = [];
  for (const r of html.split(/<tr[ >]/i).slice(1)) {
    if (!/data-target=["']#detailsModal["']/i.test(r)) continue;
    const cim = r.match(/>\s*(W\d{6,})\s*</)?.[1];
    if (!cim) continue;
    const grab = (attr: string) =>
      r.match(new RegExp(`data-${attr}=["']([^"']*)["']`, "i"))?.[1]?.trim() || null;
    out.push({
      cim,
      rcp: grab("linkrcp"),
      pro: grab("linkpro"),
      amb: grab("linkamb"),
      tip: grab("tipinreg"),
    });
  }
  return out;
}

async function main() {
  const first = await fetchPage(1);
  if (!first) throw new Error("Could not fetch page 1");
  const maxPage = Math.max(
    1,
    ...[...first.matchAll(/[?&]page=(\d+)/g)].map((m) => Number(m[1])),
  );
  console.log(`Listing has ${maxPage} pages; scraping…`);

  const rows = new Map<string, DocRow>();
  let failed = 0;
  for (let start = 1; start <= maxPage; start += CONCURRENCY) {
    const pages = Array.from(
      { length: Math.min(CONCURRENCY, maxPage - start + 1) },
      (_, i) => start + i,
    );
    const htmls = await Promise.all(pages.map((p) => fetchPage(p)));
    htmls.forEach((html, i) => {
      if (!html) {
        failed++;
        console.warn(`  page ${pages[i]} failed`);
        return;
      }
      for (const row of parsePage(html)) rows.set(row.cim, row);
    });
    if (start % 200 === 1) console.log(`  …page ${start}+, ${rows.size} medicines so far`);
    await sleep(100);
  }
  console.log(`Scraped ${rows.size} medicines (${failed} page fetches failed).`);

  // Batch-update by CIM. Cast params to text so VALUES with nulls type-check.
  const all = [...rows.values()];
  for (let i = 0; i < all.length; i += 500) {
    const batch = all.slice(i, i + 500);
    const tuples = batch.map(
      (r) =>
        sql`(${r.cim}::text, ${r.rcp}::text, ${r.pro}::text, ${r.amb}::text, ${r.tip}::text)`,
    );
    await db1.execute(sql`
      UPDATE tier1.medicines m
      SET rcp_url = v.rcp, prospect_url = v.pro, ambalaj_url = v.amb, reg_type = v.tip
      FROM (VALUES ${sql.join(tuples, sql`,`)}) AS v(cim, rcp, pro, amb, tip)
      WHERE m.cim_code = v.cim
    `);
  }

  const [c] = (await db1.execute(sql`
    SELECT count(*) FILTER (WHERE rcp_url IS NOT NULL)::int rcp,
           count(*) FILTER (WHERE prospect_url IS NOT NULL)::int pro,
           count(*) FILTER (WHERE ambalaj_url IS NOT NULL)::int amb
    FROM tier1.medicines
  `)) as unknown as { rcp: number; pro: number; amb: number }[];
  console.log(`✓ Updated. Medicines with links — RCP: ${c.rcp}, Prospect: ${c.pro}, Ambalaj: ${c.amb}`);
  process.exit(0);
}

main().catch((e) => {
  console.error("Scrape failed:", e);
  process.exit(1);
});
