import { sendAdminEmail } from "@/lib/email";

import type { SyncResult } from "./engine";

// §5.3: high-priority anomaly kinds also notify by email. Called from the
// Inngest jobs (not the engine) so tests driving the engine never send mail.
const HIGH_PRIORITY = new Set([
  "schema_drift",
  "withdrawn_active_medicine",
  "status_change",
]);

export async function notifyEscalation(
  source: string,
  result: SyncResult,
): Promise<void> {
  const urgent = result.anomalies.filter((k) => HIGH_PRIORITY.has(k));
  if (result.outcome !== "escalated" || urgent.length === 0) return;
  await sendAdminEmail(
    `[NeuralMed] Anomalie nomenclator medicamente (${source}): ${urgent.join(", ")}`,
    `Sincronizarea sursei "${source}" a fost escaladată și NU a fost aplicată.\n` +
      `Anomalii: ${result.anomalies.join(", ")}\n` +
      `Rezolvare: pagina Medicație → Anomalii de sincronizare.`,
  );
}
