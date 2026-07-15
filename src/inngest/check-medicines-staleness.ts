import { runStalenessCheck } from "@/features/medicines/sync/staleness";
import { sendAdminEmail } from "@/lib/email";

import { inngest } from "./client";

// Staleness alarm (brief §5.4): a daily job INDEPENDENT of the sync jobs, so
// it still fires when they're broken. Warn/alarm → anomaly + email. Hard sync
// failures go to Sentry via the sync functions' onFailure; staleness is the
// admin-facing "a source has gone quiet" signal.
export const checkMedicinesStaleness = inngest.createFunction(
  {
    id: "check-medicines-staleness",
    retries: 2,
    triggers: [{ cron: "0 6 * * *" }, { event: "medicines/check.staleness" }],
  },
  async ({ step }) => {
    const result = await step.run("evaluate", () => runStalenessCheck(new Date()));
    await step.run("notify", async () => {
      if (result.raised.length === 0) return;
      const lines = result.raised.map((r) => `- ${r.source}: ${r.level}`).join("\n");
      await sendAdminEmail(
        `[NeuralMed] Nomenclator medicamente neactualizat (${result.raised.length})`,
        `Următoarele surse au depășit pragul de vechime:\n${lines}\n` +
          `Verificați pagina Medicație → Anomalii de sincronizare.`,
      );
    });
    return result;
  },
);
