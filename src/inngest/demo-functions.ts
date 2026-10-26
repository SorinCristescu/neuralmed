// Inngest functions registered in the demo deployment (DEMO_MODE=1,
// docs/plans/cabinet-demo.md): the scribe pipeline, the nightly demo reset,
// and the jobs that message a Pacient only through the one patient e-mail
// sender, whose demo rule guards them (lib/demo/mail.ts): the forms
// invitations (plan formulare-pacient-e2e, Pas 7) and the memento (ticket
// #115). Nothing else that messages, bills, reports or syncs.
export const DEMO_FUNCTION_IDS: readonly string[] = [
  "process-visit-recording",
  "sweep-stuck-visits",
  "generate-visit-summary",
  "demo-reset",
  "send-invitations",
  "send-reminders",
];

/** Functions that exist only in the demo deployment (never in production). */
export const DEMO_ONLY_FUNCTION_IDS: readonly string[] = ["demo-reset"];
