"use client";

import * as React from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { getRuns } from "@/features/workflows/server/workflowActions";

import { STATUS_LABEL } from "./catalog";
import { Select } from "./fields";

// Rulări (step 11): every run, newest first, filterable by workflow/status.

type Run = NonNullable<Awaited<ReturnType<typeof getRuns>>>[number];

const STATUSES = ["queued", "running", "waiting", "succeeded", "failed", "cancelled"] as const;
const TRIGGER: Record<string, string> = { manual: "Manual", schedule: "Programare", event: "Eveniment", webhook: "Webhook" };

const fmt = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Bucharest" }) : "—";

function duration(r: Run): string {
  if (!r.startedAt || !r.finishedAt) return "—";
  const ms = new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime();
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function RunsTab({ workflows }: { workflows: { id: string; name: string }[] }) {
  const [workflowId, setWorkflowId] = React.useState("all");
  const [status, setStatus] = React.useState("all");
  const [runs, setRuns] = React.useState<Run[] | null>(null);
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    void getRuns({
      ...(workflowId !== "all" ? { workflowId } : {}),
      ...(status !== "all" ? { status: status as (typeof STATUSES)[number] } : {}),
      limit: 100,
    }).then((r) => live && setRuns(r ?? []));
    return () => {
      live = false;
    };
  }, [workflowId, status, tick]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-64">
          <Select
            value={workflowId}
            onChange={setWorkflowId}
            options={[{ value: "all", label: "Toate workflow-urile" }, ...workflows.map((w) => ({ value: w.id, label: w.name }))]}
          />
        </div>
        <div className="w-48">
          <Select
            value={status}
            onChange={setStatus}
            options={[{ value: "all", label: "Toate stările" }, ...STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
          />
        </div>
        <NMButton variant="ghost" size="sm" onClick={() => setTick((t) => t + 1)}>
          <RefreshCw aria-hidden /> Reîmprospătează
        </NMButton>
      </div>

      {!runs ? (
        <p className="font-mono text-xs uppercase text-muted-foreground">Se încarcă…</p>
      ) : runs.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Nicio rulare.
        </p>
      ) : (
        <table className="w-full font-mono text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-[0.04em] text-muted-foreground">
              <th className="py-2 pr-4 font-medium">Pornită</th>
              <th className="py-2 pr-4 font-medium">Workflow</th>
              <th className="py-2 pr-4 font-medium">Declanșator</th>
              <th className="py-2 pr-4 font-medium">Stare</th>
              <th className="py-2 font-medium">Durată</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className="border-b border-border-muted">
                <td className="py-2 pr-4 text-xs">
                  <Link href={`/platform/automations/runs/${r.id}`} className="hover:text-primary">
                    {fmt(r.createdAt)}
                  </Link>
                </td>
                <td className="py-2 pr-4 text-xs">{r.workflowName}</td>
                <td className="py-2 pr-4 text-xs">
                  {TRIGGER[r.triggerKind] ?? r.triggerKind}
                  {r.mode === "test" && " · test"}
                </td>
                <td className={`py-2 pr-4 text-xs uppercase ${r.status === "failed" ? "text-destructive" : ""}`} title={r.error ?? undefined}>
                  {STATUS_LABEL[r.status] ?? r.status}
                </td>
                <td className="py-2 text-xs">{duration(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
