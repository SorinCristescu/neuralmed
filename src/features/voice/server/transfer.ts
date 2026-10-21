import "server-only";

import { sql } from "drizzle-orm";
import { eq } from "drizzle-orm";

import type { ConversationState } from "@/features/reception/server/conversation";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony } from "@/lib/db/tier1/schema";
import { escapeXml } from "@/lib/messaging/voice";

// Live transfer of a receptionist call to a person (transfer_to_human,
// docs/plans/receptie-ai-v2.md §4.7). After the relay has spoken "Vă fac
// legătura…", the app redirects the live Twilio call to <Dial> the cabinet's
// transfer number (the assistant's mobile):
//   * the colleague first hears a whisper with the one-line summary
//     (/api/webhooks/twilio/whisper), then is bridged;
//   * caller ID is the cabinet's Twilio number — Twilio may not present a
//     non-Twilio Romanian number on an outbound leg;
//   * nobody answers within 20 s → /api/webhooks/twilio/transfer reconnects
//     the caller to the receptionist, which offers to take a message.
// URLs carry only ids (practice, conversation), never the caller's details.

export const TRANSFER_TIMEOUT_S = 20;

export function transferTwiml(input: {
  to: string;
  callerId: string | null;
  actionUrl: string;
  whisperUrl: string;
}): string {
  const callerId = input.callerId ? ` callerId="${escapeXml(input.callerId)}"` : "";
  return (
    `<?xml version="1.0" encoding="UTF-8"?><Response>` +
    `<Dial timeout="${TRANSFER_TIMEOUT_S}"${callerId} action="${escapeXml(input.actionUrl)}" method="POST">` +
    `<Number url="${escapeXml(input.whisperUrl)}" method="POST">${escapeXml(input.to)}</Number>` +
    `</Dial></Response>`
  );
}

export function whisperTwiml(summary: string | null): string {
  const text = `Apel transferat de la recepția automată.${summary ? ` ${summary}` : ""}`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="ro-RO">${escapeXml(text)}</Say></Response>`;
}

function webhookBase(): string | null {
  const base = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  return base ? base.replace(/\/$/, "") : null;
}

type Thread = { id: string; state: ConversationState };

async function voiceThread(practiceId: string, callerPhone: string): Promise<Thread | null> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.read", resourceTable: "tier2.conversations" },
    async (tx) =>
      (await tx.execute(sql`
        select id, state from tier2.conversations
        where practice_id = ${practiceId} and patient_phone = ${callerPhone} and channel = 'voice'
        limit 1
      `)) as unknown as { id: string; state: ConversationState }[],
  );
  return rows[0] ?? null;
}

/** The colleague's whisper: the summary the receptionist wrote. */
export async function transferSummary(practiceId: string, conversationId: string): Promise<string | null> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.read", resourceTable: "tier2.conversations", resourceId: conversationId },
    async (tx) =>
      (await tx.execute(sql`
        select state from tier2.conversations where id = ${conversationId}
      `)) as unknown as { state: ConversationState }[],
  );
  return rows[0]?.state.pendingTransfer?.summary ?? null;
}

/** Redirects the live call to the transfer number. */
export async function startTransfer(
  ctx: { practiceId: string; callSid: string; callerPhone: string },
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const base = webhookBase();
  if (!sid || !token || !base) return { ok: false, reason: "twilio_not_configured" };

  const thread = await voiceThread(ctx.practiceId, ctx.callerPhone);
  const pending = thread?.state.pendingTransfer;
  if (!thread || !pending?.to) return { ok: false, reason: "no_pending_transfer" };

  const [tel] = await db1
    .select({ twilioNumber: cabinetTelephony.twilioNumber })
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, ctx.practiceId))
    .limit(1);

  const q = `p=${encodeURIComponent(ctx.practiceId)}&c=${encodeURIComponent(thread.id)}`;
  const twiml = transferTwiml({
    to: pending.to,
    callerId: tel?.twilioNumber ?? null,
    actionUrl: `${base}/api/webhooks/twilio/transfer?${q}`,
    whisperUrl: `${base}/api/webhooks/twilio/whisper?${q}`,
  });
  const res = await fetchFn(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls/${ctx.callSid}.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ Twiml: twiml }).toString(),
  });
  if (!res.ok) return { ok: false, reason: `twilio_http_${res.status}` };
  return { ok: true };
}

/** The transfer is over (answered or not): forget it on the thread. */
export async function clearPendingTransfer(practiceId: string, conversationId: string): Promise<void> {
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations", resourceId: conversationId },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
           set state = state || '{"pendingTransfer": null}'::jsonb
         where id = ${conversationId}
      `),
  );
}
