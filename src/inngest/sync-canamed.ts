import { fetchSource, runMedicinesSync } from "@/features/medicines/sync/engine";
import { notifyEscalation } from "@/features/medicines/sync/notify";
import { db1 } from "@/lib/db/tier1/client";
import { medSyncRun } from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// CANAMED maximum-prices sync (brief §4.4): weekly. preturi.ms.ro goes "in
// construction" during price-correction windows — the engine records that as
// outcome='source_unavailable' (a NORMAL state, §5.4): no anomaly, no page,
// but the staleness clock keeps ticking.
export const syncCanamed = inngest.createFunction(
  {
    id: "sync-canamed-prices",
    retries: 3,
    triggers: [{ cron: "0 4 * * 2" }, { event: "medicines/sync.canamed" }],
    onFailure: async ({ error }) => {
      await db1.insert(medSyncRun).values({
        source: "canamed",
        finishedAt: new Date(),
        outcome: "failed",
        error: `terminal: ${error.message}`,
      });
    },
  },
  async ({ step }) => {
    const result = await step.run("sync", () =>
      runMedicinesSync("canamed", { getBytes: () => fetchSource("canamed") }),
    );
    await step.run("notify", () => notifyEscalation("canamed", result));
    return result;
  },
);
