import { ensurePatientAccount } from "@/features/portal/server/account-provision";

import { inngest } from "./client";

// Ticket #83: a Pacient registered (or completed) with an email gets a Cont
// de pacient and one welcome e-mail. Off unless PATIENT_ACCOUNTS_ENABLED=1.
export const ensurePatientAccountFn = inngest.createFunction(
  { id: "ensure-patient-account", triggers: [{ event: "patient/account.ensure" }], retries: 3 },
  async ({ event, step }) => {
    const { practiceId, patientId } = event.data as { practiceId: string; patientId: string };
    return step.run("ensure", () => ensurePatientAccount({ practiceId, patientId }));
  },
);
