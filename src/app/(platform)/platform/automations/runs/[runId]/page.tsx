import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { RunActions } from "@/components/features/platform/automations/RunActions";
import { RunSteps } from "@/components/features/platform/automations/RunSteps";
import { STATUS_LABEL } from "@/components/features/platform/automations/catalog";
import { getRun, getWorkflow } from "@/features/workflows/server/workflows";
import { parseGraph } from "@/features/workflows/types";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Rulare workflow" };
export const dynamic = "force-dynamic";

const fmt = (d: Date | null) =>
  d ? d.toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Bucharest" }) : "—";

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  await requirePlatformCap("workflows");
  const { runId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(runId)) notFound();
  const detail = await getRun(runId);
  if (!detail) notFound();
  const { run, steps } = detail;
  const workflow = await getWorkflow(run.workflowId);

  // Node names come from the graph the run executed.
  let names: Record<string, string> = {};
  if (run.draftGraph) {
    names = Object.fromEntries(parseGraph(run.draftGraph).nodes.map((n) => [n.id, n.name]));
  } else if (workflow) {
    names = Object.fromEntries(workflow.draftGraph.nodes.map((n) => [n.id, n.name]));
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-8">
        <Link href="/platform/automations" className="flex w-fit items-center gap-2 font-mono text-xs uppercase text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Automatizări
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-sans text-2xl font-bold tracking-tight">{workflow?.name ?? "Workflow șters"}</h1>
            <p className="mt-1 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
              {STATUS_LABEL[run.status] ?? run.status}
              {run.mode === "test" && " · test"} · pornită {fmt(run.createdAt)} · încheiată {fmt(run.finishedAt)}
            </p>
            {run.error && <p className="mt-3 border border-destructive bg-danger-soft p-3 font-mono text-xs">{run.error}</p>}
          </div>
          <RunActions runId={run.id} workflowId={run.workflowId} status={run.status} />
        </div>
        <RunSteps
          steps={steps.map((s) => ({
            nodeId: s.nodeId,
            name: names[s.nodeId] ?? s.nodeId,
            status: s.status,
            itemCount: s.itemCount,
            attempt: s.attempt,
            error: s.error,
            output: s.output as Record<string, Record<string, unknown>[]> | null,
            ms: s.finishedAt ? s.finishedAt.getTime() - s.startedAt.getTime() : null,
          }))}
        />
      </div>
    </main>
  );
}
