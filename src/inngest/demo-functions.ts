// Inngest functions registered in the demo deployment (DEMO_MODE=1,
// docs/plans/cabinet-demo.md): the scribe pipeline and the nightly demo
// reset only. Nothing that messages, bills, reports or syncs.
export const DEMO_FUNCTION_IDS: readonly string[] = [
  "process-visit-recording",
  "sweep-stuck-visits",
  "generate-visit-summary",
  "demo-reset",
];

/** Functions that exist only in the demo deployment (never in production). */
export const DEMO_ONLY_FUNCTION_IDS: readonly string[] = ["demo-reset"];
