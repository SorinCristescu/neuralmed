import { ensureDemoCabinet } from "@/lib/demo/cabinet";
import { isDemo } from "@/lib/demo/mode";
import { resetDemoDatabase } from "@/lib/demo/reset";
import { purgeDemoStorage } from "@/lib/demo/storage";

import { inngest } from "./client";

// Nightly demo reset (docs/plans/cabinet-demo.md §Step 5.3). Registered only
// in the demo deployment (src/inngest/demo-functions.ts), and it refuses to
// run anywhere else.
//
// 1. wipe all practice data (reference data kept)
// 2. delete the cabinets' files (uploaded recordings, documents)
// 3. rebuild the cabinets used in the last 7 days, re-dated to today, so the
//    morning's first demo opens instantly; the others rebuild on next visit.
export const demoReset = inngest.createFunction(
  {
    id: "demo-reset",
    retries: 1,
    triggers: [{ cron: "TZ=Europe/Bucharest 0 3 * * *" }, { event: "demo/reset" }],
  },
  async ({ step }) => {
    if (!isDemo()) return { skipped: "not the demo deployment" };
    const report = await step.run("wipe-database", () => resetDemoDatabase());
    await step.run("purge-storage", () => purgeDemoStorage());
    let rebuilt = 0;
    for (const owner of report.recentOwners) {
      if (owner.key.startsWith("prospect:")) continue; // rebuilt on visit, after the expiry check
      await step.run(`rebuild-${owner.key}`, async () => {
        await ensureDemoCabinet(owner);
      });
      rebuilt++;
    }
    return { truncated: report.truncated.length, rebuilt };
  },
);
