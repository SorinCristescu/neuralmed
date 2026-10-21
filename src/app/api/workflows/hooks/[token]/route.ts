import { and, count, eq, gt } from "drizzle-orm";

import { startRun } from "@/features/workflows/server/runs";
import { hashToken, signatureMatches, webhookSigningSecret } from "@/features/workflows/server/webhooks";
import { db1 } from "@/lib/db/tier1/client";
import { workflowRuns, workflows, workflowTriggers } from "@/lib/db/tier1/schema";
import { isDemo } from "@/lib/demo/mode";

// Inbound webhook for Automatizări (docs/plans/automatizari.md, step 13).
// The token in the URL finds the trigger by its sha256; an optional HMAC
// signature proves the caller holds the signing secret. The body is capped
// at 256 KB and each workflow takes at most 30 calls a minute. Answers 202
// with the run id; the run itself happens on Inngest.

const MAX_BODY = 256 * 1024;
const PER_MINUTE = 30;

const json = (status: number, body: unknown) => Response.json(body, { status });

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (isDemo()) return json(404, { error: "not_found" });
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return json(404, { error: "not_found" });

  const [trigger] = await db1
    .select({
      workflowId: workflowTriggers.workflowId,
      versionId: workflowTriggers.versionId,
      config: workflowTriggers.config,
      status: workflows.status,
    })
    .from(workflowTriggers)
    .innerJoin(workflows, eq(workflows.id, workflowTriggers.workflowId))
    .where(
      and(
        eq(workflowTriggers.webhookTokenHash, hashToken(token)),
        eq(workflowTriggers.kind, "webhook"),
        eq(workflowTriggers.enabled, true),
      ),
    )
    .limit(1);
  if (!trigger || trigger.status !== "active") return json(404, { error: "not_found" });

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY) return json(413, { error: "body_too_large" });
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BODY) return json(413, { error: "body_too_large" });

  const config = trigger.config as { nodeId?: string; requireSignature?: boolean };
  if (config.requireSignature !== false) {
    const secret = webhookSigningSecret(trigger.workflowId, String(config.nodeId ?? ""));
    if (!signatureMatches(secret, raw, req.headers.get("x-neuralmed-signature"))) {
      return json(401, { error: "bad_signature" });
    }
  }

  const [recent] = await db1
    .select({ n: count() })
    .from(workflowRuns)
    .where(
      and(
        eq(workflowRuns.workflowId, trigger.workflowId),
        eq(workflowRuns.triggerKind, "webhook"),
        gt(workflowRuns.createdAt, new Date(Date.now() - 60_000)),
      ),
    );
  if (Number(recent?.n ?? 0) >= PER_MINUTE) return json(429, { error: "rate_limited" });

  let body: unknown = raw;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    // Not JSON: the workflow gets the text.
  }
  const url = new URL(req.url);
  try {
    const runId = await startRun({
      workflowId: trigger.workflowId,
      mode: "live",
      triggerKind: "webhook",
      triggerData: { body, query: Object.fromEntries(url.searchParams), receivedAt: new Date().toISOString() },
      source: { versionId: trigger.versionId },
    });
    return json(202, { runId });
  } catch {
    return json(503, { error: "not_started" });
  }
}
