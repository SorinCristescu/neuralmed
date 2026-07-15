import {
  extractPdfText,
  ingestRcpForMedicine,
  medicinesNeedingRcp,
} from "@/features/medicines/rcp/ingest";

import { inngest } from "./client";

// RCP document sync (brief §9.2): weekly, AFTER the nomenclator sync. Fetches
// RCP PDFs for medicines whose link is new/changed — links DISCOVERED from
// the nomenclator row, never constructed. Rate-limited (concurrency: 1 + a
// small per-run batch) so ~31,500 medicines are a polite backfill, not a
// burst. No LLM anywhere in the path (§9.3): extract (unpdf) → slice (pure).
const BATCH_PER_RUN = 200;

async function fetchPdf(url: string): Promise<Uint8Array | null> {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) return null; // source down is a normal, retryable state
  return new Uint8Array(await res.arrayBuffer());
}

export const syncRcp = inngest.createFunction(
  {
    id: "sync-rcp-documents",
    retries: 2,
    // Politeness: one PDF at a time across the fleet.
    concurrency: [{ limit: 1 }],
    triggers: [{ cron: "0 5 * * 1" }, { event: "medicines/sync.rcp" }],
  },
  async ({ step }) => {
    const todo = await step.run("discover", () => medicinesNeedingRcp(BATCH_PER_RUN));

    let ingested = 0;
    let unchanged = 0;
    let unavailable = 0;
    let sliceFailures = 0;
    for (const [i, m] of todo.entries()) {
      const result = await step.run(`rcp-${i}`, () =>
        ingestRcpForMedicine(m.cimCode, m.rcpUrl, {
          fetchPdf,
          extractText: extractPdfText,
        }),
      );
      if (result.outcome === "ingested") {
        ingested++;
        if (result.sliceOk === false) sliceFailures++;
      } else if (result.outcome === "unchanged") unchanged++;
      else unavailable++;
    }

    return { discovered: todo.length, ingested, unchanged, unavailable, sliceFailures };
  },
);
