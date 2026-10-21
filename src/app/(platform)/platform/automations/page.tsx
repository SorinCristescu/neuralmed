import Link from "next/link";

import { ApprovalsTab } from "@/components/features/platform/automations/ApprovalsTab";
import { ConnectionsTab } from "@/components/features/platform/automations/ConnectionsTab";
import { NewWorkflowButton } from "@/components/features/platform/automations/NewWorkflowButton";
import { RunsTab } from "@/components/features/platform/automations/RunsTab";
import { WorkflowRowActions } from "@/components/features/platform/automations/WorkflowRowActions";
import { STATUS_LABEL } from "@/components/features/platform/automations/catalog";
import { WorkflowStatusBadge } from "@/components/features/platform/automations/StatusVisuals";
import { listPendingApprovals } from "@/features/workflows/server/approvals";
import { listCredentials } from "@/features/workflows/server/credentials";
import { listWorkflows } from "@/features/workflows/server/workflows";
import { nextScheduled } from "@/features/workflows/server/scheduler";
import { requirePlatformCap } from "@/lib/auth/platform-context";
import { NMTabs, NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";

export const metadata = { title: "Automatizări" };
export const dynamic = "force-dynamic";

// Automatizări: staff-built workflows over platform data, run by Inngest
// (docs/plans/automatizari.md). superAdmin-only; requirePlatformCap 404s
// everyone else.

const fmt = (d: Date) => d.toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

function triggerLabel(t: { kind: string; config: unknown } | null): string {
  if (!t) return "—";
  if (t.kind === "schedule") return String((t.config as { label?: string }).label ?? "Programare");
  if (t.kind === "event") return `Eveniment: ${String((t.config as { label?: string }).label ?? "")}`;
  return { manual: "Manual", event: "Eveniment", webhook: "Webhook" }[t.kind] ?? t.kind;
}

export default async function PlatformAutomationsPage() {
  await requirePlatformCap("workflows");
  const [workflows, schedules, credentials, approvals] = await Promise.all([
    listWorkflows(),
    nextScheduled(),
    listCredentials(),
    listPendingApprovals(),
  ]);
  const nextRun = new Map(schedules.map((s) => [s.workflowId, s.nextRunAt]));

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <NMTabs defaultValue="workflows" className="min-h-0 flex-1">
          <div className="flex items-center justify-between gap-4">
            <NMTabsList>
              <NMTabsTrigger value="workflows">Workflow-uri</NMTabsTrigger>
              <NMTabsTrigger value="runs">Rulări</NMTabsTrigger>
              <NMTabsTrigger value="approvals">Aprobări{approvals.length ? ` (${approvals.length})` : ""}</NMTabsTrigger>
              <NMTabsTrigger value="connections">Conexiuni</NMTabsTrigger>
            </NMTabsList>
            <NewWorkflowButton />
          </div>

          <NMTabsContent value="workflows" className="min-h-0 overflow-y-auto pt-6">
            {workflows.length === 0 ? (
              <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
                Niciun workflow încă. Creați primul cu „Workflow nou”.
              </p>
            ) : (
              <table className="w-full font-mono text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-[0.04em] text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Nume</th>
                    <th className="py-2 pr-4 font-medium">Declanșator</th>
                    <th className="py-2 pr-4 font-medium">Stare</th>
                    <th className="py-2 pr-4 font-medium">Ultima rulare</th>
                    <th className="py-2 pr-4 font-medium">7 zile</th>
                    <th className="py-2 pr-4 font-medium">Modificat</th>
                    <th className="py-2 font-medium" aria-label="Acțiuni" />
                  </tr>
                </thead>
                <tbody>
                  {workflows.map((w) => (
                    <tr key={w.id} className="border-b border-border-muted">
                      <td className="py-3 pr-4">
                        <Link href={`/platform/automations/${w.id}`} className="font-medium hover:text-primary">
                          {w.name}
                        </Link>
                        {w.description && <p className="text-xs text-muted-foreground">{w.description}</p>}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {triggerLabel(w.trigger)}
                        {nextRun.get(w.id) && w.status === "active" && (
                          <span className="block text-muted-foreground">următoarea: {fmt(nextRun.get(w.id)!)}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <WorkflowStatusBadge status={w.status} />
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {w.lastRun
                          ? `${STATUS_LABEL[w.lastRun.status] ?? w.lastRun.status}${w.lastRun.mode === "test" ? " (test)" : ""} · ${fmt(w.lastRun.createdAt)}`
                          : "—"}
                      </td>
                      <td className="py-3 pr-4 text-xs">
                        {w.runs7d} rulări{w.failures7d ? ` · ${w.failures7d} eșuate` : ""}
                      </td>
                      <td className="py-3 pr-4 text-xs text-muted-foreground">{fmt(w.updatedAt)}</td>
                      <td className="py-3">
                        <WorkflowRowActions id={w.id} name={w.name} status={w.status} published={!!w.activeVersionId} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </NMTabsContent>
          <NMTabsContent value="runs" className="min-h-0 overflow-y-auto pt-6">
            <RunsTab workflows={workflows.map((w) => ({ id: w.id, name: w.name }))} />
          </NMTabsContent>
          <NMTabsContent value="approvals" className="min-h-0 overflow-y-auto pt-6">
            <ApprovalsTab rows={approvals} />
          </NMTabsContent>
          <NMTabsContent value="connections" className="min-h-0 overflow-y-auto pt-6">
            <ConnectionsTab rows={credentials} />
          </NMTabsContent>
        </NMTabs>
      </div>
    </main>
  );
}
