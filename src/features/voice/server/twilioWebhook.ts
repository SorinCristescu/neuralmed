import "server-only";

import type { NextRequest } from "next/server";

import { validateTwilioSignature, webhookUrlFromRequest } from "@/lib/messaging/twilio";

// Shared front door for the transfer webhooks: Twilio signature over the
// exact public URL + POST params, fail-closed without the auth token, and the
// practice/conversation ids we put in the URL (never caller details).

const UUID = /^[0-9a-f-]{36}$/i;

export type TransferWebhook = {
  params: Record<string, string>;
  practiceId: string;
  conversationId: string;
};

export async function readTransferWebhook(
  request: NextRequest,
): Promise<TransferWebhook | { status: number }> {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) return { status: 503 };
  const form = await request.formData().catch(() => null);
  if (!form) return { status: 400 };
  const params: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") params[k] = v;
  const signature = request.headers.get("x-twilio-signature");
  if (
    !signature ||
    !validateTwilioSignature({ url: webhookUrlFromRequest(request), params, signature, authToken })
  ) {
    return { status: 401 };
  }
  const url = new URL(request.url);
  const practiceId = url.searchParams.get("p") ?? "";
  const conversationId = url.searchParams.get("c") ?? "";
  if (!UUID.test(practiceId) || !UUID.test(conversationId)) return { status: 400 };
  return { params, practiceId, conversationId };
}
