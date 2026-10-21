"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, RotateCcw, Square } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { cancelRunAction, retryRunAction } from "@/features/workflows/server/workflowActions";
import { notify } from "@/lib/toast";

const ACTIVE = new Set(["queued", "running", "waiting"]);

export function RunActions({ runId, workflowId, status }: { runId: string; workflowId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);

  // While the run is in progress, refresh the page every 2 seconds.
  React.useEffect(() => {
    if (!ACTIVE.has(status)) return;
    const t = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(t);
  }, [status, router]);

  const retry = async () => {
    setBusy(true);
    const res = await retryRunAction(runId);
    setBusy(false);
    if (!res.ok) return notify.error(res.message);
    router.push(`/platform/automations/runs/${res.runId}`);
  };

  const cancel = async () => {
    setBusy(true);
    const res = await cancelRunAction(runId);
    setBusy(false);
    if (!res.ok) notify.error(res.message);
    router.refresh();
  };

  return (
    <div className="flex flex-wrap gap-2">
      <NMButton variant="ghost" size="sm" onClick={() => router.refresh()}>
        <RefreshCw aria-hidden /> Reîmprospătează
      </NMButton>
      {ACTIVE.has(status) ? (
        <NMButton variant="ghost" size="sm" onClick={cancel} disabled={busy}>
          <Square aria-hidden /> Anulează
        </NMButton>
      ) : (
        <NMButton variant="ghost" size="sm" onClick={retry} disabled={busy}>
          <RotateCcw aria-hidden /> Reîncearcă
        </NMButton>
      )}
      <Link href={`/platform/automations/${workflowId}`} className="inline-flex items-center border border-border px-4 py-2 font-mono text-xs uppercase tracking-[0.04em] hover:bg-primary hover:text-white">
        Deschide editorul
      </Link>
    </div>
  );
}
