import "server-only";

import { isDemo } from "@/lib/demo/mode";

// Minimal admin email escalation (brief §5.3) — generalised from the single
// Resend call in onboarding. Env-gated and best-effort: email is a
// notification channel, never the system of record (the anomaly row is).

export async function sendAdminEmail(
  subject: string,
  text: string,
): Promise<void> {
  if (isDemo()) return; // demo deployment: no e-mail (docs/plans/cabinet-demo.md)
  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.MEDICINES_ALERT_EMAIL;
  if (!apiKey || !to) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM ?? "NeuralMed <onboarding@resend.dev>",
        to: [to],
        subject,
        text,
      }),
    });
  } catch {
    // Best-effort — the anomaly queue is the durable signal.
  }
}
