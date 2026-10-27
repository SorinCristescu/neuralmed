import { sendDueFollowups } from "@/features/followup/server/send";

import { inngest } from "./client";

// Ticket #93: every 15 minutes, the follow-ups that fell due are announced to
// the patient (e-mail and push) and wait for them in the portal. Off unless
// PATIENT_ACCOUNTS_ENABLED=1.
export const sendFollowups = inngest.createFunction(
  { id: "send-followups", triggers: [{ cron: "*/15 * * * *" }] },
  async ({ step }) => step.run("send", () => sendDueFollowups()),
);
