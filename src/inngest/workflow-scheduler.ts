import { runDueSchedules } from "@/features/workflows/server/scheduler";

import { inngest } from "./client";

// Automatizări scheduler (docs/plans/automatizari.md, step 11). Inngest
// crons are fixed in code, so ONE cron ticks every minute and starts the
// workflows whose own schedule is due (tier1.workflow_triggers).
export const workflowScheduler = inngest.createFunction(
  { id: "workflow-scheduler", retries: 1, concurrency: [{ limit: 1 }], triggers: [{ cron: "* * * * *" }] },
  async ({ step }) => step.run("start-due", () => runDueSchedules(new Date())),
);
