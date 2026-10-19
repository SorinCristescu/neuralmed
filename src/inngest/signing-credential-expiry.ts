import { sweepCredentialExpiry } from "@/features/agent/server/core";
import { sendPracticeAdminEmail } from "@/features/notifications/server/email";

import { inngest } from "./client";

// Qualified certificates expire (usually yearly), and an expired one stops
// e-prescriptions and CNAS reporting cold. Daily: move credentials to
// expiring/expired by date, and email the practice at 45 and 15 days before
// expiry and on the day it lapses. Content: certificate holder name and
// date — no patient data.
export const signingCredentialExpiry = inngest.createFunction(
  {
    id: "signing-credential-expiry",
    retries: 2,
    triggers: [{ cron: "0 7 * * *" }, { event: "signing/credential.expiry" }],
  },
  async ({ step }) => {
    const notices = await step.run("sweep", () => sweepCredentialExpiry(new Date()));
    await step.run("notify", async () => {
      for (const n of notices) {
        const who = n.subject ?? "un medic din cabinet";
        const subject =
          n.daysLeft > 0
            ? `[NeuralMed] Certificatul calificat expiră în ${n.daysLeft} zile`
            : "[NeuralMed] Certificatul calificat a expirat";
        const text =
          (n.daysLeft > 0
            ? `Certificatul calificat al lui ${who} expiră pe ${n.validTo}.\n`
            : `Certificatul calificat al lui ${who} a expirat pe ${n.validTo}.\n` +
              `Rețetele electronice și raportările CNAS semnate cu el nu mai pot fi trimise.\n`) +
          `Reînnoiți-l la furnizor, apoi înregistrați-l la casa de asigurări și conectați-l din ` +
          `Profil → Certificatul meu.`;
        await sendPracticeAdminEmail(n.practiceId, subject, text);
      }
    });
    return { notified: notices.length };
  },
);
