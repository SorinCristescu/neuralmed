import { scrapeMedlife, scrapeSynevo } from "@/features/lab/scrape";

import { inngest } from "./client";

// Monthly lab-catalogue refresh. Both sources are server-rendered, so the
// scrape runs over plain fetch inside the function (no runtime browser).
// Dual trigger: monthly cron + a manual `lab/sync.<source>` event (the Lab
// tab's Re-sincronizează button). Staggered days to be polite to each site.

export const syncLabSynevo = inngest.createFunction(
  {
    id: "sync-lab-synevo",
    retries: 2,
    triggers: [{ cron: "0 3 1 * *" }, { event: "lab/sync.synevo" }],
  },
  async ({ step }) => {
    const count = await step.run("scrape", () => scrapeSynevo());
    return { source: "synevo", count };
  },
);

export const syncLabMedlife = inngest.createFunction(
  {
    id: "sync-lab-medlife",
    retries: 2,
    triggers: [{ cron: "0 3 2 * *" }, { event: "lab/sync.medlife" }],
  },
  async ({ step }) => {
    const count = await step.run("scrape", () => scrapeMedlife());
    return { source: "medlife", count };
  },
);
