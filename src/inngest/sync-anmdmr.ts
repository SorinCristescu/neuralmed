import { fetchSource, runMedicinesSync } from "@/features/medicines/sync/engine";
import { notifyEscalation } from "@/features/medicines/sync/notify";
import { db1 } from "@/lib/db/tier1/client";
import { medSyncRun } from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// ANMDMR nomenclator sync (brief §4.4): weekly — identity changes are
// irregular, weekly is cheap. Thin wrapper: all pipeline logic (hash,
// fingerprint, stage, diff, apply) lives in the engine so tests drive it
// with fixture bytes. Dual trigger: cron (Monday 04:00) + manual event.
// Payload carries nothing — medicines data is public reference data anyway.
//
// The file is fetched into memory, applied, and NOT persisted (uploadRaw →
// null): no raw copy is kept, so nothing to clean up and no storage bucket
// needed. Change-detection still works — the snapshot row records the file's
// sha256, so an unchanged weekly file is a logged no-op.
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
      runMedicinesSync("anmdmr", {
        getBytes: () => fetchSource("anmdmr"),
        uploadRaw: async () => null, // keep no raw file
      }),
    );
    await step.run("notify", () => notifyEscalation("anmdmr", result));
    return result;
  },
);
