"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { addVoice, removeVoice } from "@/features/platform/server/voicesActions";
import type { VoiceWithUsage } from "@/features/assistant/server/voiceStore";
import type { VoiceGender } from "@/features/assistant/voices";
import { notify } from "@/lib/toast";

const GENDER_LABEL: Record<VoiceGender, string> = {
  female: "Feminină",
  male: "Masculină",
};

// Platform voice catalog (superAdmin only — Baze de date → Voci). Lists each
// voice with how many doctors use it, adds new voices, and removes them.
export function VoicesTable({
  voices,
  canEdit,
}: {
  voices: VoiceWithUsage[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [removeTarget, setRemoveTarget] = React.useState<VoiceWithUsage | null>(
    null,
  );

  const [voiceId, setVoiceId] = React.useState("");
  const [name, setName] = React.useState("");
  const [gender, setGender] = React.useState<VoiceGender>("female");
  const [description, setDescription] = React.useState("");

  const totalUsers = voices.reduce((s, v) => s + v.usageCount, 0);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !voiceId.trim() || !name.trim()) return;
    setPending(true);
    try {
      const result = await addVoice({ voiceId, name, gender, description });
      if (!result.ok) {
        notify.error(result.message);
        return;
      }
      notify.success(`Vocea „${name}” a fost adăugată.`);
      setVoiceId("");
      setName("");
      setDescription("");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  async function handleRemove() {
    if (!removeTarget || pending) return;
    setPending(true);
    try {
      const result = await removeVoice({ id: removeTarget.id });
      if (!result.ok) {
        notify.error(result.message);
        return;
      }
      notify.warning(`Vocea „${removeTarget.name}” a fost eliminată.`);
      setRemoveTarget(null);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {canEdit && (
        <form
          onSubmit={handleAdd}
          className="grid shrink-0 gap-3 border border-border-muted bg-card p-4 sm:grid-cols-[1fr_1fr_auto]"
        >
          <NMField label="Nume" htmlFor="v-name">
            <NMInput
              id="v-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ex. Antonia"
            />
          </NMField>
          <NMField label="ElevenLabs voice id" htmlFor="v-id">
            <NMInput
              id="v-id"
              value={voiceId}
              onChange={(e) => setVoiceId(e.target.value)}
              placeholder="ex. 3z9q8Y7plHbvhDZehEII"
            />
          </NMField>
          <div className="grid gap-2">
            <NMLabel htmlFor="v-gender">Gen</NMLabel>
            <NMSelect value={gender} onValueChange={(v) => setGender(v as VoiceGender)}>
              <NMSelectTrigger id="v-gender" aria-label="Gen">
                <NMSelectValue />
              </NMSelectTrigger>
              <NMSelectContent>
                <NMSelectItem value="female">Feminină</NMSelectItem>
                <NMSelectItem value="male">Masculină</NMSelectItem>
              </NMSelectContent>
            </NMSelect>
          </div>
          <NMField label="Descriere" htmlFor="v-desc" className="sm:col-span-2">
            <NMInput
              id="v-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="ex. caldă și energică"
            />
          </NMField>
          <div className="flex items-end">
            <NMButton
              type="submit"
              disabled={pending || !voiceId.trim() || !name.trim()}
            >
              <Plus aria-hidden /> Adaugă
            </NMButton>
          </div>
        </form>
      )}

      <p className="shrink-0 font-mono text-xs text-muted-foreground">
        {voices.length} voci · {totalUsers}{" "}
        {totalUsers === 1 ? "utilizare" : "utilizări"} de către medici
      </p>

      <div className="min-h-0 flex-1 overflow-auto border border-border-muted">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 bg-card">
            <tr className="border-b border-border-muted text-left">
              {["Nume", "Gen", "Descriere", "Voice id", "Utilizatori", ""].map(
                (h, i) => (
                  <th
                    key={i}
                    className="p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground"
                  >
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {voices.map((v) => (
              <tr key={v.id} className="border-b border-dashed border-border-muted">
                <td className="p-3 font-mono text-sm">{v.name}</td>
                <td className="p-3 font-mono text-xs text-muted-foreground">
                  {GENDER_LABEL[v.gender]}
                </td>
                <td className="p-3 font-mono text-xs text-muted-foreground">
                  {v.description}
                </td>
                <td className="p-3 font-mono text-[11px] text-faint">{v.voiceId}</td>
                <td className="p-3">
                  <span
                    className={
                      v.usageCount > 0
                        ? "inline-block bg-success-soft px-2 py-0.5 font-mono text-xs text-foreground"
                        : "font-mono text-xs text-faint"
                    }
                  >
                    {v.usageCount}
                  </span>
                </td>
                <td className="p-3 text-right">
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Elimină vocea ${v.name}`}
                      disabled={pending}
                      onClick={() => setRemoveTarget(v)}
                      className="inline-flex text-muted-foreground transition-colors duration-150 ease-out hover:text-destructive disabled:pointer-events-none disabled:opacity-50"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <NMDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      >
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Eliminați vocea?</NMDialogTitle>
            <NMDialogDescription>
              {`Vocea „${removeTarget?.name}” va fi ștearsă din catalog.`}
              {removeTarget && removeTarget.usageCount > 0
                ? ` ${removeTarget.usageCount} ${
                    removeTarget.usageCount === 1 ? "medic o folosește" : "medici o folosesc"
                  } — nu vor mai putea alege această voce, dar setarea lor actuală rămâne funcțională.`
                : ""}
            </NMDialogDescription>
          </NMDialogHeader>
          <NMDialogFooter>
            <NMButton
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => setRemoveTarget(null)}
            >
              Anulează
            </NMButton>
            <NMButton
              variant="danger"
              size="sm"
              disabled={pending}
              onClick={handleRemove}
            >
              Elimină vocea
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>
    </div>
  );
}
