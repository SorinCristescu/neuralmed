import { z } from "zod";

import { PLATFORM_EVENTS, platformEventLabel } from "@/features/workflows/events";
import { defineNode } from "@/features/workflows/registry";

// "Eveniment" (step 12): starts the workflow when something happens on the
// platform (a demo request, a payment…). The run's trigger item is the
// entity the event is about, loaded by the dispatcher
// (src/features/workflows/server/dispatch.ts), plus `event`.
export const triggerEvent = defineNode({
  type: "trigger.event",
  label: "Eveniment",
  category: "trigger",
  description: "Pornește workflow-ul când se întâmplă ceva pe platformă: o cerere de demo, o abonare, o plată…",
  params: z.object({
    event: z.enum(PLATFORM_EVENTS.map((e) => e.type) as [string, ...string[]]),
  }),
  fields: [
    {
      key: "event",
      label: "Când",
      kind: "select",
      options: PLATFORM_EVENTS.map((e) => ({ value: e.type, label: e.label })),
      help: "Elementul primit este înregistrarea la care se referă evenimentul (cererea, abonatul, cabinetul…).",
    },
  ],
  required: ["event"],
  inputs: [],
  outputs: ["main"],
  sideEffect: "none",
  trigger: {
    kind: "event",
    register(params) {
      const event = String(params.event ?? "");
      return { config: { event, label: platformEventLabel(event) } };
    },
  },
  async execute(ctx) {
    return { main: [ctx.scope().trigger] };
  },
});
