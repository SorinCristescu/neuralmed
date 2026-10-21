import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Webhook triggers (docs/plans/automatizari.md, step 13). A "Webhook" node's
// address and signing secret are DERIVED from WORKFLOW_SECRET, the workflow
// and the node, so they stay the same across publishes and are never
// stored; the trigger row keeps only the sha256 of the address token, which
// is how an incoming call finds its workflow.

function secret(): string {
  const s = process.env.WORKFLOW_SECRET?.trim();
  if (!s || s.length < 32) throw new Error("WORKFLOW_SECRET is not set (32+ characters).");
  return s;
}

const mac = (label: string) => createHmac("sha256", secret()).update(label).digest("base64url");

export function webhookToken(workflowId: string, nodeId: string): string {
  return mac(`hook:${workflowId}:${nodeId}`);
}

export function webhookSigningSecret(workflowId: string, nodeId: string): string {
  return mac(`sig:${workflowId}:${nodeId}`);
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function webhookUrl(workflowId: string, nodeId: string): string {
  const base = (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return `${base}/api/workflows/hooks/${webhookToken(workflowId, nodeId)}`;
}

/** X-NeuralMed-Signature: hex HMAC-SHA256 of the raw body with the signing secret. */
export function signatureMatches(signingSecret: string, rawBody: string, header: string | null): boolean {
  if (!header) return false;
  const want = Buffer.from(createHmac("sha256", signingSecret).update(rawBody).digest("hex"));
  const got = Buffer.from(header.trim().replace(/^sha256=/, ""));
  return got.length === want.length && timingSafeEqual(got, want);
}
