"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMInput, NMLabel, NMTextarea } from "@/components/nm/input";
import { createWorkflowAction } from "@/features/workflows/server/workflowActions";
import { notify } from "@/lib/toast";

export function NewWorkflowButton() {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const res = await createWorkflowAction({ name, description: description || undefined });
    setBusy(false);
    if (!res.ok) return notify.error(res.message);
    router.push(`/platform/automations/${res.id}`);
  };

  return (
    <NMDialog>
      <NMDialogTrigger asChild>
        <NMButton size="sm">
          <Plus aria-hidden /> Workflow nou
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <form onSubmit={create} className="grid gap-5">
          <NMDialogHeader>
            <NMDialogTitle>Workflow nou</NMDialogTitle>
          </NMDialogHeader>
          <div className="grid gap-2">
            <NMLabel htmlFor="wf-name">Nume</NMLabel>
            <NMInput id="wf-name" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} placeholder="ex. Plăți restante → echipa" />
          </div>
          <div className="grid gap-2">
            <NMLabel htmlFor="wf-desc">Descriere (opțional)</NMLabel>
            <NMTextarea id="wf-desc" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <NMDialogFooter>
            <NMButton type="submit" disabled={!name.trim() || busy}>
              {busy ? "Se creează…" : "Creează și deschide editorul"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}
