import { scrapeMedlife } from "@/features/lab/scrape";

// One-off MedLife lab-catalogue scrape (same code the monthly cron runs).
// Run: node --env-file=.env.local --import tsx scripts/scrape-lab-medlife.ts
(async () => {
  console.log("Scraping MedLife lab glossary…");
  const n = await scrapeMedlife();
  console.log(`✓ MedLife lab_tests: ${n} analyses.`);
  process.exit(0);
})().catch((e) => {
  console.error("Scrape failed:", e);
  process.exit(1);
});
