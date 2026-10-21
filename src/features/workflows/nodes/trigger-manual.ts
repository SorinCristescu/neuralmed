import { z } from "zod";

import { defineNode } from "@/features/workflows/registry";

// Started by "Rulează" in the editor or the list. The run's input (optional
// test JSON) becomes the single item flowing out.
export const triggerManual = defineNode({
  type: "trigger.manual",
  label: "Pornire manuală",
  category: "trigger",
  description: "Pornește workflow-ul la apăsarea butonului Rulează.",
  params: z.object({ sample: z.string().optional() }),
  fields: [
    {
      key: "sample",
      label: "Date de test (JSON, opțional)",
      kind: "textarea",
      placeholder: '{ "email": "office@exemplu.ro" }',
    },
  ],
  inputs: [],
  outputs: ["main"],
  sideEffect: "none",
  trigger: { kind: "manual" },
  async execute(ctx) {
    return { main: [ctx.scope().trigger] };
  },
});
