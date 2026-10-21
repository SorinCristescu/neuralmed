import { sweepDemoAccess } from "@/features/demo/server/access";

import { inngest } from "./client";

// Real app, daily: prospect demo accesses that expired (14 days) or were
// revoked lose their Clerk side. The user we created is deleted, which ends
// every demo session; a borrowed real account only loses the demo metadata.
// The demo cabinet itself goes in the demo app's nightly reset.
export const demoAccessExpiry = inngest.createFunction(
  {
    id: "demo-access-expiry",
    retries: 2,
    triggers: [{ cron: "TZ=Europe/Bucharest 30 2 * * *" }, { event: "demo/access.sweep" }],
  },
  async ({ step }) => step.run("sweep", () => sweepDemoAccess(new Date())),
);
