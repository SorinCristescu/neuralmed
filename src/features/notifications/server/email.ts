import "server-only";

import { RESEND_SEND_URL, isDemo } from "@/lib/demo/mode";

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
  // one exception, e-mail to a Pacient, has its own sender (patient-email.ts).
  if (isDemo()) return true;
  return (await postToResend(input, { post: fetch, apiKey: process.env.RESEND_API_KEY })).ok;
};

/** How Resend's send endpoint is reached; tests and the demo pass their own. */
export type ResendPost = (url: string, init: RequestInit) => Promise<Response>;

/** What one POST to Resend came to: its message id, or why it did not leave. */
export type ResendResult =
  | { ok: true; id: string | null }
  | { ok: false; error: "no_key" | `http_${number}` };

/**
 * One message to Resend's send endpoint. A network error or an aborted
 * `signal` throws; every other outcome is in the result. The status only, never the body or the recipient,
 * reaches the log.
 */
export async function postToResend(
  input: Parameters<EmailSender>[0],
  opts: { post: ResendPost; apiKey: string | undefined; signal?: AbortSignal },
): Promise<ResendResult> {
  const from = input.from ?? process.env.RESEND_FROM ?? "NeuralMed <office@neuralmed.io>";
  if (!opts.apiKey) return { ok: false, error: "no_key" };
  const res = await opts.post(RESEND_SEND_URL, {
    method: "POST",
    signal: opts.signal,
    headers: {
      Authorization: `Bearer ${opts.apiKey}`,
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
    console.error(`[email] send failed: HTTP ${res.status}`);
    return { ok: false, error: `http_${res.status}` };
  }
  const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
  return { ok: true, id: typeof body?.id === "string" ? body.id : null };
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
