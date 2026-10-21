import { z } from "zod";

import { defineNode } from "@/features/workflows/registry";
import { describeCron, nextRuns, SCHEDULE_PRESETS, validateCron } from "@/features/workflows/schedule";

// "Programare" (step 11): runs the workflow on a cron schedule, Bucharest
// time. Publishing registers the first run time; the scheduler moves it on.
export const triggerSchedule = defineNode({
  type: "trigger.schedule",
  label: "Programare",
  category: "trigger",
  description: "Pornește workflow-ul periodic (zilnic, săptămânal, la oră fixă…), ora României.",
  params: z.object({
    cron: z.string().trim().superRefine((v, ctx) => {
      const issue = validateCron(v);
      if (issue) ctx.addIssue({ code: "custom", message: issue });
    }),
  }),
  fields: [
    {
      key: "cron",
      label: "Când",
      kind: "cron",
      options: SCHEDULE_PRESETS.map((p) => ({ value: p.cron, label: p.label })),
      help: "Alegeți un program sau scrieți o expresie cron (minut oră zi lună zi-a-săptămânii).",
    },
  ],
  required: ["cron"],
  inputs: [],
  outputs: ["main"],
  sideEffect: "none",
  trigger: {
    kind: "schedule",
    register(params, now) {
      const cron = String(params.cron ?? "").trim();
      return { config: { cron, label: describeCron(cron) }, nextRunAt: nextRuns(cron, now, 1)[0] };
    },
  },
  async execute(ctx) {
    return { main: [ctx.scope().trigger] };
  },
});
