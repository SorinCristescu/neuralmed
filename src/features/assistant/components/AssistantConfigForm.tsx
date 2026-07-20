"use client";

import * as React from "react";

import { saveMyAssistantConfig } from "@/features/assistant/server/configActions";
import type { AssistantConfig } from "@/features/assistant/server/config";
import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { notify } from "@/lib/toast";

// Assistant setup (TASK-099, 🟣 one-time): name, voice, activation mode,
// spoken-PHI opt-in. Persona is opt-in — the defaults stay plain. The
// continuous mode is desktop-only and lands with the wake word (TASK-106);
// it is selectable here so the preference round-trips.

export function AssistantConfigForm({ initial }: { initial: AssistantConfig }) {
  const [config, setConfig] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    void saveMyAssistantConfig(config)
      .then((res) => {
        if (res.ok) notify.success("Setările asistentului au fost salvate.");
        else notify.error(res.error);
      })
      .catch(() => notify.error("Setările nu au putut fi salvate."))
      .finally(() => setSaving(false));
  };

  return (
    <form onSubmit={save} className="grid max-w-xl gap-5">
      <div className="grid gap-2">
        <NMLabel htmlFor="assistant-name">Numele asistentului</NMLabel>
        <NMInput
          id="assistant-name"
          value={config.assistantName}
          maxLength={40}
          onChange={(e) =>
            setConfig((c) => ({ ...c, assistantName: e.target.value }))
          }
        />
        <p className="text-xs text-muted-foreground">
          Asistentul se prezintă întotdeauna ca automat, indiferent de nume.
        </p>
      </div>

      <div className="grid gap-2">
        <NMLabel htmlFor="assistant-voice">Voce (ElevenLabs voice id)</NMLabel>
        <NMInput
          id="assistant-voice"
          value={config.voiceId ?? ""}
          placeholder="implicit"
          maxLength={64}
          onChange={(e) =>
            setConfig((c) => ({ ...c, voiceId: e.target.value || null }))
          }
        />
      </div>

      <div className="grid gap-2">
        <NMLabel htmlFor="assistant-mode">Mod de activare</NMLabel>
        <NMSelect
          value={config.activationMode}
          onValueChange={(v) =>
            setConfig((c) => ({
              ...c,
              activationMode: v as AssistantConfig["activationMode"],
            }))
          }
        >
          <NMSelectTrigger id="assistant-mode">
            <NMSelectValue />
          </NMSelectTrigger>
          <NMSelectContent>
            <NMSelectItem value="push_to_talk">
              Apăsați pentru a vorbi (implicit)
            </NMSelectItem>
            <NMSelectItem value="continuous">
              Ascultare continuă (doar desktop, cu indicator vizibil)
            </NMSelectItem>
          </NMSelectContent>
        </NMSelect>
      </div>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={config.spokenPhi}
          onChange={(e) =>
            setConfig((c) => ({ ...c, spokenPhi: e.target.checked }))
          }
          className="mt-1"
        />
        <span>
          Permite răspunsuri clinice rostite cu voce tare
          <span className="block text-xs text-muted-foreground">
            Implicit, răspunsurile despre pacienți apar doar pe ecran — rostite,
            pot fi auzite de alte persoane din încăpere.
          </span>
        </span>
      </label>

      <NMButton type="submit" size="sm" disabled={saving} className="w-fit">
        {saving ? "Se salvează…" : "Salvează"}
      </NMButton>
    </form>
  );
}
