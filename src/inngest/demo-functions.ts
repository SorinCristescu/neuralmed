// Inngest functions registered in the demo deployment (DEMO_MODE=1,
// docs/plans/cabinet-demo.md): the scribe pipeline, the nightly demo reset,
// and the jobs that message a Pacient only through the one patient e-mail
// sender, whose demo rule guards them (lib/demo/mail.ts): the forms
// invitations (plan formulare-pacient-e2e, Pas 7) and the memento (ticket
// #115). Plus drafting a form imported from a document (Formulare › Formular
// nou › Din document), which only writes the cabinet's own draft. Nothing
// else that messages, bills, reports or syncs.
export const DEMO_FUNCTION_IDS: readonly string[] = [
  "process-visit-recording",
  "draft-form-from-upload",
  "sweep-stuck-visits",
  "generate-visit-summary",
  "demo-reset",
  "send-invitations",
  "send-reminders",
];

/** Functions that exist only in the demo deployment (never in production). */
export const DEMO_ONLY_FUNCTION_IDS: readonly string[] = ["demo-reset"];
