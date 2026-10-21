import "server-only";

import { isDemo } from "@/lib/demo/mode";

import { eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Admin email via Resend (TASK-071). Plain fetch — no SDK for one endpoint.
// Recipient = the practice's contact email (0026); no key or no address →
// skip and say so (email is best-effort, in-app state is the source of
// truth). CONTENT RULE: business aggregates only, never PHI.

export type EmailSender = (input: {
  to: string;
  subject: string;
  text: string;
}) => Promise<boolean>;

export const sendViaResend: EmailSender = async (input) => {
  // Demo deployment: never e-mail anyone (docs/plans/cabinet-demo.md).
  if (isDemo()) return true;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM ?? "NeuralMed <noreply@neuralmed.ro>";
  if (!key) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [input.to], subject: input.subject, text: input.text }),
  });
  if (!res.ok) {
    // Status only — no body echo, no recipient in the error.
    console.error(`[email] send failed: HTTP ${res.status}`);
    return false;
  }
  return true;
};

export async function sendPracticeAdminEmail(
  practiceId: string,
  subject: string,
  text: string,
  sender: EmailSender = sendViaResend,
): Promise<boolean> {
  const [practice] = await db1
    .select({ contactEmail: practices.contactEmail })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  if (!practice?.contactEmail) return false;
  try {
    return await sender({ to: practice.contactEmail, subject, text });
  } catch (err) {
    console.error(
      "[email] admin email failed:",
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
