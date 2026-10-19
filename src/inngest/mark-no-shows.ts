import { markNoShows } from "@/features/schedule/server/no-show";

import { inngest } from "./client";

// Every 5 minutes: unconfirmed appointments whose start time has passed become
// Neprezentat (features/schedule/server/no-show.ts). The calendar already draws
// them as missed from the start minute, so the lag only affects the status.
export const markNoShowsFn = inngest.createFunction(
  { id: "mark-no-shows", triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    const result = await step.run("mark", () => markNoShows());
    return { ok: true, ...result };
  },
);
