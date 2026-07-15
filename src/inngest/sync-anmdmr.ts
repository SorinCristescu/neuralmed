import { fetchSource, runMedicinesSync } from "@/features/medicines/sync/engine";
import { notifyEscalation } from "@/features/medicines/sync/notify";
import { db1 } from "@/lib/db/tier1/client";
import { medSyncRun } from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// ANMDMR nomenclator sync (brief §4.4): weekly — identity changes are
// irregular, weekly is cheap. Thin wrapper: all pipeline logic (hash,
// fingerprint, stage, diff, apply) lives in the engine so tests drive it
// with fixture bytes. Dual trigger: cron + manual event, like heartbeat.
// Payload carries nothing — medicines data is public reference data anyway.
export const syncAnmdmr = inngest.createFunction(
  {
    id: "sync-anmdmr-nomenclator",
    retries: 3,
    triggers: [{ cron: "0 4 * * 1" }, { event: "medicines/sync.anmdmr" }],
    // Terminal failure after retries: record it so the staleness clock and
    // the admin page can tell "nothing happened" from "nothing ran" (§5).
    onFailure: async ({ error }) => {
      await db1.insert(medSyncRun).values({
        source: "anmdmr",
        finishedAt: new Date(),
        outcome: "failed",
        error: `terminal: ${error.message}`,
      });
    },
  },
  async ({ step }) => {
    const result = await step.run("sync", () =>
      runMedicinesSync("anmdmr", { getBytes: () => fetchSource("anmdmr") }),
    );
    await step.run("notify", () => notifyEscalation("anmdmr", result));
    return result;
  },
);
