"use client";

import * as React from "react";
import { Loader2, Volume2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import {
  getAssistantVoices,
  getMyAssistantConfig,
  saveMyAssistantConfig,
} from "@/features/assistant/server/configActions";
import type { AssistantConfig } from "@/features/assistant/server/config";
import {
  DEFAULT_GENDER,
  findVoice,
  VOICE_PREVIEW_TEXT,
  voicesByGender,
  type Voice,
  type VoiceGender,
} from "@/features/assistant/voices";
import { notify } from "@/lib/toast";

// Per-doctor assistant voice (Profile → Preferințe). Gender → voice list from
// the platform-managed catalog (tier1.voices), with a live preview of a fixed
// Romanian medical line. Self-gates: the actions return null/[] for
// non-physicians and when the catalog is empty.
export function VoicePreference() {
  const [config, setConfig] = React.useState<AssistantConfig | null | undefined>(
    undefined,
  );
  const [voices, setVoices] = React.useState<Voice[] | null>(null);

  React.useEffect(() => {
    Promise.all([getMyAssistantConfig(), getAssistantVoices()]).then(
      ([c, vs]) => {
        setConfig(c);
        setVoices(vs);
      },
    );
  }, []);

  if (config === undefined || voices === null) return null; // loading
  if (config === null || voices.length === 0) return null; // not physician / empty
  return <VoicePicker config={config} voices={voices} />;
}

function VoicePicker({
  config,
  voices,
}: {
  config: AssistantConfig;
  voices: Voice[];
}) {
  const savedVoice =
    config.voiceId && voices.some((v) => v.voiceId === config.voiceId)
      ? config.voiceId
      : null;
  const savedGender = findVoice(voices, savedVoice)?.gender ?? DEFAULT_GENDER;

  const [gender, setGender] = React.useState<VoiceGender>(savedGender);
  const [voiceId, setVoiceId] = React.useState<string>(
    savedVoice ??
      voicesByGender(voices, savedGender)[0]?.voiceId ??
      voices[0].voiceId,
  );
  const [saving, setSaving] = React.useState(false);
  const [previewing, setPreviewing] = React.useState(false);

  const audioRef = React.useRef<HTMLAudioElement>(null);
  const urlRef = React.useRef<string | null>(null);

  const options = voicesByGender(voices, gender);
  const selected = findVoice(voices, voiceId);
  const dirty = voiceId !== (savedVoice ?? "");

  React.useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  function onGender(g: VoiceGender) {
    setGender(g);
    const list = voicesByGender(voices, g);
    if (!list.some((v) => v.voiceId === voiceId) && list[0]) {
      setVoiceId(list[0].voiceId);
    }
  }

  async function preview() {
    if (previewing) return;
    setPreviewing(true);
    try {
      const res = await fetch("/api/assistant/voice-preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voiceId }),
      });
      if (res.status === 204) {
        notify.error("Previzualizarea vocii nu este configurată.");
        return;
      }
      if (!res.ok) {
        notify.error("Nu s-a putut reda vocea.");
        return;
      }
      const blob = await res.blob();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(blob);
      if (audioRef.current) {
        audioRef.current.src = urlRef.current;
        await audioRef.current.play();
      }
    } catch {
      notify.error("Nu s-a putut reda vocea.");
    } finally {
      setPreviewing(false);
    }
  }

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const result = await saveMyAssistantConfig({ ...config, voiceId });
      if (!result.ok) {
        notify.error(result.error);
        return;
      }
      notify.success("Vocea asistentului a fost salvată.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div>
        <NMLabel>Vocea asistentului</NMLabel>
        <p className="mt-1 font-mono text-xs text-faint">
          Alegeți vocea cu care vă vorbește asistentul. Ascultați o mostră
          înainte de a salva.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <NMLabel htmlFor="voice-gender">Gen vocal</NMLabel>
          <NMSelect value={gender} onValueChange={(v) => onGender(v as VoiceGender)}>
            <NMSelectTrigger id="voice-gender" aria-label="Gen vocal">
              <NMSelectValue />
            </NMSelectTrigger>
            <NMSelectContent>
              <NMSelectItem value="female">Feminină</NMSelectItem>
              <NMSelectItem value="male">Masculină</NMSelectItem>
            </NMSelectContent>
          </NMSelect>
        </div>

        <div className="grid gap-2">
          <NMLabel htmlFor="voice-name">Voce</NMLabel>
          <NMSelect value={voiceId} onValueChange={setVoiceId}>
            <NMSelectTrigger id="voice-name" aria-label="Voce">
              <NMSelectValue />
            </NMSelectTrigger>
            <NMSelectContent>
              {options.map((v) => (
                <NMSelectItem key={v.voiceId} value={v.voiceId}>
                  {v.name}
                </NMSelectItem>
              ))}
            </NMSelectContent>
          </NMSelect>
        </div>
      </div>

      {selected && (
        <p className="font-mono text-xs text-muted-foreground">
          {selected.name} — {selected.description}
        </p>
      )}

      <div className="grid gap-2 border border-border-muted bg-surface-card p-4">
        <div className="flex items-center justify-between gap-3">
          <NMLabel>Mostră</NMLabel>
          <NMButton
            type="button"
            variant="ghost"
            size="sm"
            disabled={previewing}
            onClick={preview}
          >
            {previewing ? (
              <Loader2 aria-hidden className="animate-spin" />
            ) : (
              <Volume2 aria-hidden />
            )}
            {previewing ? "Se încarcă…" : "Ascultă vocea"}
          </NMButton>
        </div>
        <p className="font-mono text-xs leading-relaxed text-faint">
          &ldquo;{VOICE_PREVIEW_TEXT}&rdquo;
        </p>
        <audio ref={audioRef} className="hidden" />
      </div>

      <div>
        <NMButton type="button" disabled={saving || !dirty} onClick={save}>
          {saving ? "Se salvează…" : "Salvează vocea"}
        </NMButton>
      </div>
    </div>
  );
}
