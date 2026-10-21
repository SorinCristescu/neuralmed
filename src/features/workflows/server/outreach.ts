import "server-only";

import { createHash } from "node:crypto";

import { and, count, eq, gt, isNotNull, sql } from "drizzle-orm";

import { addOptOut, hashOptOutValue } from "@/features/platform/server/campaigns";
import { unsubscribeToken, type UnsubscribeList } from "@/features/workflows/unsubscribe";
import { db1 } from "@/lib/db/tier1/client";
import { newsletters, workflowSendLog } from "@/lib/db/tier1/schema";

// Outreach safety for the "Trimite e-mail" node (docs/plans/automatizari.md,
// step 16): whitelisted senders, opt-outs, and the send log behind the
// per-recipient and daily caps. Recipients are logged as sha256 hashes only.

const DEFAULT_FROM = "NeuralMed <noreply@neuralmed.ro>";
/** Across all workflows, per day, unless WORKFLOW_EMAIL_DAILY_CAP says otherwise. */
const DEFAULT_GLOBAL_DAILY_CAP = 500;

/** The From addresses a workflow may use: WORKFLOW_FROM_ADDRESSES, then RESEND_FROM. */
export function fromAddresses(env: Record<string, string | undefined> = process.env): string[] {
  const listed = (env.WORKFLOW_FROM_ADDRESSES ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const fallback = env.RESEND_FROM?.trim() || DEFAULT_FROM;
  return [...new Set([...listed, fallback])];
}

export function globalDailyCap(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.WORKFLOW_EMAIL_DAILY_CAP);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_GLOBAL_DAILY_CAP;
}

export const recipientHash = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

/** Opted out of this list, or of all NeuralMed prospecting (Campanii registry). */
export async function isOptedOut(email: string, list: UnsubscribeList): Promise<boolean> {
  const address = email.trim().toLowerCase();
  const [registry] = await db1.execute<{ found: boolean }>(sql`
    select exists(
      select 1 from tier1.prospect_opt_outs
      where kind = 'email' and value_hash = ${hashOptOutValue("email", address)}
    ) as found`);
  if (registry?.found) return true;
  if (list !== "newsletter") return false;
  const [row] = await db1
    .select({ id: newsletters.id })
    .from(newsletters)
    .where(and(eq(newsletters.email, address), isNotNull(newsletters.unsubscribedAt)))
    .limit(1);
  return !!row;
}

export async function sentWithin(workflowId: string, hash: string, days: number): Promise<boolean> {
  if (days <= 0) return false;
  const [row] = await db1
    .select({ id: workflowSendLog.id })
    .from(workflowSendLog)
    .where(
      and(
        eq(workflowSendLog.workflowId, workflowId),
        eq(workflowSendLog.recipientHash, hash),
        gt(workflowSendLog.createdAt, new Date(Date.now() - days * 86_400_000)),
      ),
    )
    .limit(1);
  return !!row;
}

/** E-mails sent in the last 24 h: by this workflow, and by all of them. */
export async function sentToday(workflowId: string): Promise<{ workflow: number; all: number }> {
  const since = new Date(Date.now() - 86_400_000);
  const [[mine], [all]] = await Promise.all([
    db1.select({ n: count() }).from(workflowSendLog).where(and(eq(workflowSendLog.workflowId, workflowId), gt(workflowSendLog.createdAt, since))),
    db1.select({ n: count() }).from(workflowSendLog).where(gt(workflowSendLog.createdAt, since)),
  ]);
  return { workflow: Number(mine?.n ?? 0), all: Number(all?.n ?? 0) };
}

export async function logSend(workflowId: string, runId: string, hash: string): Promise<void> {
  await db1.insert(workflowSendLog).values({ channel: "email", recipientHash: hash, workflowId, runId });
}

function secret(): string {
  const s = process.env.WORKFLOW_SECRET?.trim();
  if (!s || s.length < 32) throw new Error("WORKFLOW_SECRET is not set (32+ characters).");
  return s;
}

export function unsubscribeUrl(email: string, list: UnsubscribeList): string {
  const base = (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}/dezabonare/${unsubscribeToken(email, list, secret())}`;
}

export function unsubscribeSecret(): string {
  return secret();
}

/** Honours an unsubscribe: the newsletter stops, or the address joins the opt-out registry. */
export async function unsubscribe(email: string, list: UnsubscribeList): Promise<void> {
  const address = email.trim().toLowerCase();
  if (list === "newsletter") {
    await db1
      .update(newsletters)
      .set({ unsubscribedAt: new Date() })
      .where(and(eq(newsletters.email, address), sql`${newsletters.unsubscribedAt} is null`));
    return;
  }
  await addOptOut({ kind: "email", value: address, reason: "Dezabonare din e-mail (Automatizări)" });
}
