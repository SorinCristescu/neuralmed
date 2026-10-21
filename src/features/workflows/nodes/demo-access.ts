import { z } from "zod";

import { issueDemoAccess } from "@/features/demo/server/access";
import { defineNode } from "@/features/workflows/registry";

// "Trimite acces demo": the "Trimite acces demo" button of Cereri demo as a
// workflow step (docs/plans/demo-lansare-si-linkuri.md). Same function, same
// rules: one open access per e-mail (a repeat re-sends the same link, at
// most hourly), at most 2 in 90 days, the e-mail sent through Resend.
//
// The step's output says what happened (`demoAccess.emailed`, `.kind`) so a
// "Dacă" after it can alert the team when the e-mail did not go out. The
// link itself is a sign-in credential and is NOT copied into the run
// history; the team finds it in Cereri demo.
export const demoAccessNode = defineNode({
  type: "demo.access",
  label: "Trimite acces demo",
  category: "send",
  description: "Emite linkul de acces la cabinetul demo (valabil 14 zile) și îl trimite pe e-mail persoanei din cerere.",
  params: z.object({
    requestId: z.string().trim().uuid("Id-ul cererii de demo nu este valid."),
  }),
  fields: [
    {
      key: "requestId",
      label: "Cererea de demo",
      kind: "text",
      expression: true,
      placeholder: "{{ $json.id }}",
      help: "Id-ul cererii. După „Eveniment: Cerere demo nouă”, lăsați {{ $json.id }}.",
    },
  ],
  required: ["requestId"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "external",
  async execute(ctx, items) {
    const out = [];
    for (const it of items) {
      const p = ctx.params(it);
      const res = await ctx.external(`acces demo pentru cererea ${p.requestId}`, () => issueDemoAccess(p.requestId));
      const demoAccess =
        "simulated" in res
          ? res
          : res.ok
            ? { ok: true, kind: res.kind, emailed: res.emailed, expiresAt: res.expiresAt }
            : { ok: false, emailed: false, message: res.message };
      out.push({ ...it, demoAccess });
    }
    return { main: out };
  },
});
