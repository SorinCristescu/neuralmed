import { z } from "zod";

import { defineNode } from "@/features/workflows/registry";

// "Webhook" (step 13): starts the workflow when another system calls its
// address (POST, JSON or text, up to 256 KB). The address and the signing
// secret are shown in the step's panel once the workflow is saved; with
// "Cere semnătură", calls without a valid X-NeuralMed-Signature get a 401.
// The trigger item: { body, query, receivedAt }.
export const triggerWebhook = defineNode({
  type: "trigger.webhook",
  label: "Webhook",
  category: "trigger",
  description: "Pornește workflow-ul când alt sistem apelează adresa lui (POST).",
  params: z.object({ requireSignature: z.boolean().default(true) }),
  fields: [
    { key: "address", label: "Adresa", kind: "webhook", help: "Activă după publicare. Nu o publicați pe site: oricine o are poate porni workflow-ul." },
    {
      key: "requireSignature",
      label: "Cere semnătură",
      kind: "boolean",
      help: "Antetul X-NeuralMed-Signature: HMAC-SHA256 (hex) al corpului cererii, cu secretul de mai sus.",
    },
  ],
  inputs: [],
  outputs: ["main"],
  sideEffect: "none",
  trigger: {
    kind: "webhook",
    register(params) {
      return { config: { requireSignature: params.requireSignature !== false } };
    },
  },
  async execute(ctx) {
    return { main: [ctx.scope().trigger] };
  },
});
