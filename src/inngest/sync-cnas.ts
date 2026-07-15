import { sql } from "drizzle-orm";

import {
  discoverCnasLinks,
  type DiscoveredLink,
} from "@/features/medicines/sync/cnas-discovery";
import { runMedicinesSync, writeAnomaly } from "@/features/medicines/sync/engine";
import { SOURCE_CONFIGS } from "@/features/medicines/sources";
import { db1 } from "@/lib/db/tier1/client";
import { medSourceSnapshot, medSyncRun } from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// CNAS sublists sync (brief §4.4/§4.5): the listing page is polled weekly,
// NEW ordinance links are discovered (never a fixed URL), and each is
// ingested in publication order with valid_from taken from the ordinance's
// stated date — never the fetch date. Zero links where history had many →
// anomaly `discovery_empty`: silence is a failure mode, not a success.
export const syncCnas = inngest.createFunction(
  {
    id: "sync-cnas-sublists",
    retries: 3,
    triggers: [{ cron: "0 4 * * 3" }, { event: "medicines/sync.cnas" }],
    onFailure: async ({ error }) => {
      await db1.insert(medSyncRun).values({
        source: "cnas",
        finishedAt: new Date(),
        outcome: "failed",
        error: `terminal: ${error.message}`,
      });
    },
  },
  async ({ step }) => {
    const discovery = await step.run("discover", async () => {
      const url = SOURCE_CONFIGS.cnas.url;
      const res = await fetch(url, { redirect: "follow" });
      if (!res.ok) {
        await db1.insert(medSyncRun).values({
          source: "cnas",
          finishedAt: new Date(),
          outcome: "source_unavailable",
        });
        return { unavailable: true as const, links: [] as DiscoveredLink[] };
      }
      const links = discoverCnasLinks(await res.text(), url);

      if (links.length === 0) {
        const [prior] = await db1
          .select({ n: sql<number>`count(*)::int` })
          .from(medSourceSnapshot)
          .where(sql`${medSourceSnapshot.source} = 'cnas'`);
        if (prior.n > 0) {
          // The page used to yield links and now yields none — the listing
          // structure likely changed. Escalate, don't log-and-forget.
          const anomalyRun = await db1
            .insert(medSyncRun)
            .values({ source: "cnas", finishedAt: new Date(), outcome: "escalated" })
            .returning({ id: medSyncRun.id });
          await writeAnomaly(anomalyRun[0].id, "discovery_empty", {
            source: "cnas",
            listingUrl: url,
          });
        } else {
          await db1.insert(medSyncRun).values({
            source: "cnas",
            finishedAt: new Date(),
            outcome: "unchanged",
            rowsIn: 0,
          });
        }
        return { unavailable: false as const, links: [] as DiscoveredLink[] };
      }

      // Skip links already ingested (match by URL; sha256 dedupe happens
      // inside the pipeline for re-published content at a new URL).
      const known = await db1
        .select({ url: medSourceSnapshot.sourceUrl })
        .from(medSourceSnapshot)
        .where(sql`${medSourceSnapshot.source} = 'cnas'`);
      const knownUrls = new Set(known.map((k) => k.url));
      const fresh = links.filter((l) => !knownUrls.has(l.url));
      // Publication order: oldest validity first, undated last.
      fresh.sort((a, b) => (a.validFrom ?? "9999").localeCompare(b.validFrom ?? "9999"));
      return { unavailable: false as const, links: fresh };
    });

    const results: { url: string; outcome: string }[] = [];
    for (const [i, link] of discovery.links.entries()) {
      const result = await step.run(`ingest-${i}`, async () => {
        if (!link.validFrom) {
          // §4.5: no derivable ordinance date → a human decides, we never
          // substitute the fetch date.
          const [run] = await db1
            .insert(medSyncRun)
            .values({ source: "cnas", finishedAt: new Date(), outcome: "escalated" })
            .returning({ id: medSyncRun.id });
          await writeAnomaly(run.id, "parse_error", {
            source: "cnas",
            reason: "link fără dată de valabilitate derivabilă",
            url: link.url,
            label: link.label,
          });
          return { url: link.url, outcome: "escalated" };
        }
        const sync = await runMedicinesSync("cnas", {
          getBytes: async () => {
            const res = await fetch(link.url, { redirect: "follow" });
            if (!res.ok) return { unavailable: true, sourceUrl: link.url };
            return {
              bytes: new Uint8Array(await res.arrayBuffer()),
              sourceUrl: link.url,
            };
          },
          validFrom: link.validFrom,
        });
        return { url: link.url, outcome: sync.outcome };
      });
      results.push(result);
    }

    return { discovered: discovery.links.length, results };
  },
);
