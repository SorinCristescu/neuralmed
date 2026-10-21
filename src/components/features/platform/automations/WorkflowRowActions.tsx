"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pause, Play, Trash2, Zap } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMConfirmDialog } from "@/components/nm/confirm-dialog";
import { PulseIcon } from "@/components/features/platform/automations/StatusVisuals";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import {
  deleteWorkflowAction,
  runWorkflowNow,
  setWorkflowStatusAction,
} from "@/features/workflows/server/workflowActions";
import { notify } from "@/lib/toast";

// Per-row actions in the workflow list (step 11). A live run really sends,
// so it asks first; so does deleting, which takes the run history with it.
export function WorkflowRowActions({ id, name, status, published }: { id: string; name: string; status: string; published: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const remove = async () => {
    try {
      const res = await deleteWorkflowAction(id);
      if (!res.ok) return void notify.error(res.message);
      notify.warning(`Workflow-ul „${name}” a fost șters.`);
      router.refresh();
    } catch {
      notify.error("Workflow-ul nu s-a putut șterge. Încercați din nou.");
    }
  };

  const deleteButton = (
    <>
      <button
        type="button"
        aria-label={`Șterge workflow-ul ${name}`}
        onClick={() => setConfirmDelete(true)}
        className="inline-flex size-[34px] shrink-0 items-center justify-center border border-border text-muted-foreground transition-colors duration-150 ease-out outline-none hover:border-destructive hover:bg-destructive hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
      >
        <Trash2 className="size-4" />
      </button>
      <NMConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Ștergeți workflow-ul?"
        description={
          <p>
            „<strong className="text-foreground">{name}</strong>” se șterge definitiv, cu toate versiunile și istoricul
            rulărilor. Nu mai pornește la programare sau la evenimente.
          </p>
        }
        confirmLabel="Șterge workflow-ul"
        pendingLabel="Se șterge…"
        tone="danger"
        onConfirm={remove}
      />
    </>
  );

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

  if (!published) {
    return (
      <div className="flex items-center justify-end gap-2">
        <span className="font-mono text-[11px] uppercase text-faint">Nepublicat</span>
        {deleteButton}
      </div>
    );
  }

  return (
    <div className="flex justify-end gap-2">
      <NMButton
        variant="ghost"
        size="sm"
        className="group"
        onClick={toggle}
        disabled={busy}
        aria-label={status === "active" ? `Pune pe pauză „${name}” (acum este activ)` : `Activează „${name}” (acum este pe pauză)`}
      >
        {status === "active" ? <PulseIcon icon={Pause} tone="warning" /> : <PulseIcon icon={Play} tone="success" />}
        {status === "active" ? "Pauză" : "Activează"}
      </NMButton>
      <NMDialog open={open} onOpenChange={setOpen}>
        <NMDialogTrigger asChild>
          <NMButton variant="ghost" size="sm" className="group" disabled={busy}>
            <PulseIcon icon={Zap} tone="primary" /> Rulează acum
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
      {deleteButton}
    </div>
  );
}
