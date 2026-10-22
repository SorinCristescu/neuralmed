import "server-only";

import { demoMailAddressAllowed, demoSubject } from "@/lib/demo/mail";
import { RESEND_SEND_URL, demoMailFetch, isDemo } from "@/lib/demo/mode";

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
  /** Optional HTML part (Automatizări outreach); the text part stays. */
  html?: string;
  /** A whitelisted sender; RESEND_FROM by default. */
  from?: string;
  /** e.g. List-Unsubscribe for marketing mail. */
  headers?: Record<string, string>;
  /** Files; with `contentId` an image shows inline where the HTML says cid:<id>. */
  attachments?: { filename: string; content: Buffer; contentId?: string }[];
}) => Promise<boolean>;

export const sendViaResend: EmailSender = async (input) => {
  // Demo deployment: never e-mail anyone (docs/plans/cabinet-demo.md). The
  // one exception, the forms e-mail, has its own sender below.
  if (isDemo()) return true;
  return postToResend(input, fetch);
};

/**
 * The patient forms e-mail (plan Pas 7). Outside the demo, the ordinary
 * sender. On the demo it really sends, to a real-looking address only, with
 * the subject marked; the per-cabinet daily cap is the caller's (dispatch.ts).
 */
export const sendFormsEmailViaResend: EmailSender = async (input) => {
  if (!isDemo()) return sendViaResend(input);
  if (!demoMailAddressAllowed(input.to)) return false;
  return postToResend({ ...input, subject: demoSubject(input.subject) }, (url, init) =>
    demoMailFetch(String(url), init ?? {}),
  );
};

async function postToResend(
  input: Parameters<EmailSender>[0],
  doFetch: (url: string, init: RequestInit) => Promise<Response>,
): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = input.from ?? process.env.RESEND_FROM ?? "NeuralMed <office@neuralmed.io>";
  if (!key) return false;
  const res = await doFetch(RESEND_SEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      text: input.text,
      // Replies land in a real mailbox even when the sending address has none.
      ...(process.env.RESEND_REPLY_TO ? { reply_to: process.env.RESEND_REPLY_TO } : {}),
      ...(input.html ? { html: input.html } : {}),
      ...(input.headers ? { headers: input.headers } : {}),
      ...(input.attachments?.length
        ? {
            attachments: input.attachments.map((a) => ({
              filename: a.filename,
              content: a.content.toString("base64"),
              ...(a.contentId ? { content_id: a.contentId } : {}),
            })),
          }
        : {}),
    }),
  });
  if (!res.ok) {
    // Status only — no body echo, no recipient in the error.
    console.error(`[email] send failed: HTTP ${res.status}`);
    return false;
  }
  return true;
}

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
