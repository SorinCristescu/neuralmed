import { scrapeSynevo } from "@/features/lab/scrape";

// One-off Synevo lab-catalogue scrape (same code the monthly cron runs).
// Run: node --env-file=.env.local --import tsx scripts/scrape-lab-synevo.ts
(async () => {
  console.log("Scraping Synevo lab catalogue…");
  const n = await scrapeSynevo();
  console.log(`✓ Synevo lab_tests: ${n} tests.`);
  process.exit(0);
})().catch((e) => {
  console.error("Scrape failed:", e);
  process.exit(1);
});
