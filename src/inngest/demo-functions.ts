// Inngest functions registered in the demo deployment (DEMO_MODE=1,
// docs/plans/cabinet-demo.md): the scribe pipeline, the nightly demo reset,
// and the forms invitations (plan formulare-pacient-e2e, Pas 7: their e-mail
// is the one message the demo really sends, see lib/demo/mode.ts). Nothing
// else that messages, bills, reports or syncs.
export const DEMO_FUNCTION_IDS: readonly string[] = [
  "process-visit-recording",
  "sweep-stuck-visits",
  "generate-visit-summary",
  "demo-reset",
  "send-invitations",
];

/** Functions that exist only in the demo deployment (never in production). */
export const DEMO_ONLY_FUNCTION_IDS: readonly string[] = ["demo-reset"];
