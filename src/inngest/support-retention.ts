import { purgeClosedAttachments } from "@/features/support/server/attachments";

import { inngest } from "./client";

// Real app, nightly (#229): the screenshots of sesizări closed more than 90
// days ago leave storage. Never registered in the demo, which keeps none.
export const supportRetention = inngest.createFunction(
  {
    id: "support-retention",
    retries: 2,
    triggers: [{ cron: "TZ=Europe/Bucharest 15 3 * * *" }, { event: "support/retention.sweep" }],
  },
  async ({ step }) => step.run("purge", () => purgeClosedAttachments(new Date())),
);
