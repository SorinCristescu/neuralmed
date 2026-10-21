"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pause, Play, Zap } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { runWorkflowNow, setWorkflowStatusAction } from "@/features/workflows/server/workflowActions";
import { notify } from "@/lib/toast";

// Per-row actions in the workflow list (step 11). A live run really sends,
// so it asks first.
export function WorkflowRowActions({ id, name, status, published }: { id: string; name: string; status: string; published: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  const toggle = async () => {
    setBusy(true);
    const res = await setWorkflowStatusAction(id, status === "active" ? "paused" : "active");
    setBusy(false);
    if (!res.ok) return notify.error(res.message);
    router.refresh();
  };

  const runLive = async () => {
    setBusy(true);
    const res = await runWorkflowNow(id, "live");
    setBusy(false);
    setOpen(false);
    if (!res.ok) return notify.error(res.message);
    router.push(`/platform/automations/runs/${res.runId}`);
  };

  if (!published) return <span className="font-mono text-[11px] uppercase text-faint">Nepublicat</span>;

  return (
    <div className="flex justify-end gap-2">
      <NMButton variant="ghost" size="sm" onClick={toggle} disabled={busy}>
        {status === "active" ? <Pause aria-hidden /> : <Play aria-hidden />}
        {status === "active" ? "Pauză" : "Activează"}
      </NMButton>
      <NMDialog open={open} onOpenChange={setOpen}>
        <NMDialogTrigger asChild>
          <NMButton variant="ghost" size="sm" disabled={busy}>
            <Zap aria-hidden /> Rulează acum
          </NMButton>
        </NMDialogTrigger>
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Rulați „{name}” acum?</NMDialogTitle>
            <NMDialogDescription>
              Este o rulare reală a versiunii publicate: notificările și e-mailurile din workflow chiar se trimit.
            </NMDialogDescription>
          </NMDialogHeader>
          <NMDialogFooter>
            <NMButton variant="ghost" onClick={() => setOpen(false)}>
              Renunță
            </NMButton>
            <NMButton onClick={runLive} disabled={busy}>
              {busy ? "Pornește…" : "Rulează"}
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>
    </div>
  );
}
