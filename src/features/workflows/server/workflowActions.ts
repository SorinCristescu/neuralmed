"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { CATEGORY_LABEL } from "@/features/workflows/registry";
import { NODES } from "@/features/workflows/nodes";
import { SOURCES } from "@/features/workflows/sources";
import {
  cancelRun,
  createWorkflow,
  deleteWorkflow,
  getRun,
  getWorkflow,
  listRuns,
  listVersions,
  listWorkflows,
  publishWorkflow,
  renameWorkflow,
  restoreVersion,
  retryRun,
  runNow,
  saveDraft,
  setWorkflowStatus,
  testNode,
} from "@/features/workflows/server/workflows";
import { graphSchema, type WorkflowGraph } from "@/features/workflows/types";
import { CREDENTIAL_TYPES, credentialNameSchema } from "@/features/workflows/credentials";
import { webhookSigningSecret, webhookUrl } from "@/features/workflows/server/webhooks";
import { decideApproval, listPendingApprovals } from "@/features/workflows/server/approvals";
import {
  createCredential,
  deleteCredential,
  listCredentials,
  renameCredential,
  testCredential,
} from "@/features/workflows/server/credentials";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { logPlatformAction, type AuditAction } from "@/lib/db/audit/log";

// Automatizări server actions (step 9). Every entry point checks the
// `workflows` capability (superAdmin-only) BEFORE reading or writing, and
// every change is written to audit.platform_log. Drafts are the exception:
// they autosave every few seconds and never run unattended, so only the
// publish that makes them live is audited.

const PATH = "/platform/automations";
const FORBIDDEN = { ok: false as const, message: "Acces doar pentru administratorii platformei." };
const INVALID = { ok: false as const, message: "Date invalide." };

const uuid = z.uuid();
const nameSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
});

async function requireWorkflows(): Promise<string | null> {
  const ctx = await getPlatformContext();
  return ctx && platformCaps(ctx).workflows ? ctx.clerkUserId : null;
}

async function audit(actor: string, action: AuditAction, resourceType: string, resourceId?: string) {
  await logPlatformAction({ actorClerkId: actor, action, resourceType, resourceId });
}

export async function getWorkflowList() {
  if (!(await requireWorkflows())) return null;
  return listWorkflows();
}

export async function getWorkflowDetail(id: string) {
  if (!(await requireWorkflows()) || !uuid.safeParse(id).success) return null;
  return getWorkflow(id);
}

export async function createWorkflowAction(input: z.infer<typeof nameSchema>) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  const parsed = nameSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  const id = await createWorkflow(actor, parsed.data);
  await audit(actor, "workflow.write", "workflow", id);
  revalidatePath(PATH);
  return { ok: true as const, id };
}

export async function saveDraftAction(id: string, graph: WorkflowGraph) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  const parsed = graphSchema.safeParse(graph);
  if (!uuid.safeParse(id).success || !parsed.success) return INVALID;
  const issues = await saveDraft(actor, id, parsed.data);
  return { ok: true as const, issues };
}

export async function renameWorkflowAction(id: string, input: z.infer<typeof nameSchema>) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  const parsed = nameSchema.safeParse(input);
  if (!uuid.safeParse(id).success || !parsed.success) return INVALID;
  await renameWorkflow(actor, id, parsed.data);
  await audit(actor, "workflow.write", "workflow", id);
  revalidatePath(PATH);
  return { ok: true as const };
}

export async function publishWorkflowAction(id: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return INVALID;
  const res = await publishWorkflow(actor, id);
  if (res.ok) {
    await audit(actor, "workflow.confirm", "workflow", id);
    revalidatePath(PATH);
  }
  return res;
}

export async function setWorkflowStatusAction(id: string, status: "active" | "paused") {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(id).success || !["active", "paused"].includes(status)) return INVALID;
  const ok = await setWorkflowStatus(actor, id, status);
  if (!ok) return { ok: false as const, message: "Publicați workflow-ul înainte de a-l activa." };
  await audit(actor, "workflow.write", "workflow", id);
  revalidatePath(PATH);
  return { ok: true as const };
}

export async function getVersions(id: string) {
  if (!(await requireWorkflows()) || !uuid.safeParse(id).success) return null;
  return listVersions(id);
}

export async function restoreVersionAction(id: string, versionId: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(id).success || !uuid.safeParse(versionId).success) return INVALID;
  const ok = await restoreVersion(actor, id, versionId);
  if (!ok) return { ok: false as const, message: "Versiunea nu există." };
  await audit(actor, "workflow.write", "workflow", id);
  return { ok: true as const };
}

export async function runWorkflowNow(id: string, mode: "live" | "test") {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(id).success || !["live", "test"].includes(mode)) return INVALID;
  let res: Awaited<ReturnType<typeof runNow>>;
  try {
    res = await runNow(actor, id, mode);
  } catch (err) {
    // RunNotStartedError (server/runs.ts), matched by name: importing runs.ts
    // here would pull the job runner into every action.
    if (!(err instanceof Error && err.name === "RunNotStartedError")) throw err;
    return { ok: false as const, message: "Rularea nu a pornit: serviciul de execuție nu a răspuns. Încercați din nou." };
  }
  if (res.ok) await audit(actor, "workflow_run.write", "workflow_run", res.runId);
  return res;
}

// Workflow-uri → the bin on a row (after a confirmation).
export async function deleteWorkflowAction(id: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return INVALID;
  const res = await deleteWorkflow(id);
  if (res.ok) {
    await audit(actor, "workflow.delete", "workflow", id);
    revalidatePath(PATH);
  }
  return res;
}

const runFilter = z.object({
  workflowId: z.uuid().optional(),
  status: z.enum(["queued", "running", "waiting", "succeeded", "failed", "cancelled"]).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

export async function getRuns(filter: z.infer<typeof runFilter>) {
  if (!(await requireWorkflows())) return null;
  const parsed = runFilter.safeParse(filter ?? {});
  return parsed.success ? listRuns(parsed.data) : null;
}

export async function getRunDetail(runId: string) {
  if (!(await requireWorkflows()) || !uuid.safeParse(runId).success) return null;
  return getRun(runId);
}

export async function cancelRunAction(runId: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(runId).success) return INVALID;
  const ok = await cancelRun(runId);
  if (ok) await audit(actor, "workflow_run.write", "workflow_run", runId);
  return ok ? { ok: true as const } : { ok: false as const, message: "Rularea s-a încheiat deja." };
}

export async function retryRunAction(runId: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(runId).success) return INVALID;
  const res = await retryRun(actor, runId);
  if (res.ok) await audit(actor, "workflow_run.write", "workflow_run", res.runId);
  return res;
}

const itemsSchema = z.array(z.record(z.string(), z.unknown())).max(200);

export async function testNodeAction(id: string, nodeId: string, items: unknown) {
  if (!(await requireWorkflows())) return FORBIDDEN;
  const parsed = itemsSchema.safeParse(items);
  if (!uuid.safeParse(id).success || !parsed.success || !nodeId) return INVALID;
  return testNode(id, nodeId, parsed.data);
}

/**
 * The editor's palette + forms: node definitions without code (no execute,
 * schemas reduced to their form hints), and the data sources' columns.
 */
export async function getNodeCatalog() {
  if (!(await requireWorkflows())) return null;
  const [credentials, workflowList] = await Promise.all([listCredentials(), listWorkflows()]);
  return {
    // Names and types only: the editor's pickers for connections and
    // sub-workflows. No secret ever reaches the browser.
    credentials: credentials.map((c) => ({ id: c.id, type: c.type, name: c.name })),
    workflows: workflowList.filter((w) => w.activeVersionId).map((w) => ({ id: w.id, name: w.name })),
    categories: CATEGORY_LABEL,
    nodes: NODES.map((n) => ({
      type: n.type,
      label: n.label,
      category: n.category,
      description: n.description,
      fields: n.fields,
      required: n.required ?? [],
      inputs: [...n.inputs],
      outputs: typeof n.outputs === "function" ? null : [...n.outputs],
      portLabels: n.portLabels ?? {},
      sideEffect: n.sideEffect,
    })),
    sources: SOURCES.map((s) => ({
      key: s.key,
      label: s.label,
      description: s.description,
      columns: s.columns.map((c) => ({ key: c.key, label: c.label, type: c.type, personal: !!c.personal, options: c.options ?? [] })),
    })),
  };
}

// ── Conexiuni (step 14) ─────────────────────────────────────────────────
// The secret goes in once and never comes back: list returns names and
// types only, and no action result carries plaintext.

export async function getCredentials() {
  if (!(await requireWorkflows())) return null;
  return listCredentials();
}

const credentialSchema = z.object({
  type: z.enum(CREDENTIAL_TYPES),
  name: credentialNameSchema,
  secret: z.record(z.string(), z.unknown()),
});

export async function createCredentialAction(input: z.infer<typeof credentialSchema>) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  const parsed = credentialSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: parsed.error.issues[0]?.message ?? INVALID.message };
  const res = await createCredential(actor, parsed.data);
  if (!res.ok) return res;
  await audit(actor, "workflow_credential.write", "workflow_credential", res.id);
  revalidatePath(PATH);
  return { ok: true as const, id: res.id };
}

export async function renameCredentialAction(id: string, name: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  const parsedName = credentialNameSchema.safeParse(name);
  if (!uuid.safeParse(id).success || !parsedName.success) return INVALID;
  const res = await renameCredential(id, parsedName.data);
  if (res.ok) {
    await audit(actor, "workflow_credential.write", "workflow_credential", id);
    revalidatePath(PATH);
  }
  return res;
}

export async function deleteCredentialAction(id: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return INVALID;
  const deleted = await deleteCredential(id);
  if (!deleted) return { ok: false as const, message: "Conexiunea nu există." };
  await audit(actor, "workflow_credential.delete", "workflow_credential", id);
  revalidatePath(PATH);
  return { ok: true as const };
}

export async function testCredentialAction(id: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(id).success) return INVALID;
  const res = await testCredential(id);
  await audit(actor, "workflow_credential.read", "workflow_credential", id);
  return res;
}

// The Webhook node's address and signing secret (step 13), for its panel.
// Both are derived (server/webhooks.ts), so they are the same before and
// after every publish.
export async function getWebhookInfo(workflowId: string, nodeId: string) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  if (!uuid.safeParse(workflowId).success || !/^[A-Za-z0-9_-]{1,64}$/.test(nodeId)) return INVALID;
  try {
    const info = { url: webhookUrl(workflowId, nodeId), secret: webhookSigningSecret(workflowId, nodeId) };
    await audit(actor, "workflow_webhook.read", "workflow", workflowId);
    return { ok: true as const, ...info };
  } catch {
    return { ok: false as const, message: "Webhook-urile nu sunt configurate pe server (WORKFLOW_SECRET)." };
  }
}

// ── Aprobări (step 15) ──────────────────────────────────────────────────

export async function getApprovals() {
  if (!(await requireWorkflows())) return null;
  return listPendingApprovals();
}

const decisionSchema = z.object({
  id: z.uuid(),
  decision: z.enum(["approved", "rejected"]),
  message: z.string().max(20_000).nullable(),
});

export async function decideApprovalAction(input: z.infer<typeof decisionSchema>) {
  const actor = await requireWorkflows();
  if (!actor) return FORBIDDEN;
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return INVALID;
  const res = await decideApproval(actor, parsed.data.id, parsed.data.decision, parsed.data.message);
  if (res.ok) {
    await audit(actor, "workflow_approval.write", "workflow_approval", parsed.data.id);
    revalidatePath(PATH);
  }
  return res;
}
