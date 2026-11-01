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
import { getAssistantVoices } from "@/features/assistant/server/configActions";
import {
  DEFAULT_GENDER,
  findVoice,
  VOICE_PREVIEW_TEXT,
  voicesByGender,
  type Voice,
  type VoiceGender,
} from "@/features/assistant/voices";
import { notify } from "@/lib/toast";

// Per-doctor assistant voice: gender → voice list from the platform-managed
// catalog (tier1.voices), with a live preview of a fixed Romanian medical
// line.
//
// This is a CONTROLLED FIELD, not a form: it owns no saved state and has no
// save button. It lives inside AssistantConfigForm, whose single Salvează
// persists the voice along with the name, activation mode and spoken-PHI
// choice — one form, one save, no way to save half the settings.
//
// Self-gating: the catalog action returns [] for a caller who may not read it
// and when no voices are published, and the field renders nothing.

export function AssistantVoiceField({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (voiceId: string) => void;
}) {
  const [voices, setVoices] = React.useState<Voice[] | null>(null);

  React.useEffect(() => {
    let live = true;
    void getAssistantVoices()
      .then((vs) => live && setVoices(vs))
      .catch(() => live && setVoices([]));
    return () => {
      live = false;
    };
  }, []);

  if (!voices || voices.length === 0) return null;
  return <VoicePicker voices={voices} value={value} onChange={onChange} />;
}

function VoicePicker({
  voices,
  value,
  onChange,
}: {
  voices: Voice[];
  value: string | null;
  onChange: (voiceId: string) => void;
}) {
  // The saved voice decides which gender list opens; a value that is not in
  // the catalog (stale id) falls back rather than showing an empty list.
  const saved = value && findVoice(voices, value) ? value : null;
  const [gender, setGender] = React.useState<VoiceGender>(
    findVoice(voices, saved)?.gender ?? DEFAULT_GENDER,
  );
  const [previewing, setPreviewing] = React.useState(false);

  const audioRef = React.useRef<HTMLAudioElement>(null);
  const urlRef = React.useRef<string | null>(null);

  const options = voicesByGender(voices, gender);
  const selected = findVoice(voices, saved);
  // Nothing chosen yet: the sample still has something to play.
  const previewId = saved ?? options[0]?.voiceId ?? voices[0].voiceId;

  React.useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  function onGender(g: VoiceGender) {
    setGender(g);
    // Switching gender only re-picks when the current voice is not in the new
    // list — otherwise it would silently overwrite a deliberate choice.
    const list = voicesByGender(voices, g);
    if (saved && !list.some((v) => v.voiceId === saved) && list[0]) {
      onChange(list[0].voiceId);
    }
  }

  async function preview() {
    if (previewing) return;
    setPreviewing(true);
    try {
      const res = await fetch("/api/assistant/voice-preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voiceId: previewId }),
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
          <NMSelect
            value={gender}
            onValueChange={(v) => onGender(v as VoiceGender)}
          >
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
          <NMSelect value={saved ?? ""} onValueChange={onChange}>
            <NMSelectTrigger id="voice-name" aria-label="Voce">
              <NMSelectValue placeholder="Vocea implicită" />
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
            hint="Ascultați o propoziție spusă cu vocea aleasă"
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
        <audio ref={audioRef} className="sr-only" />
      </div>
    </div>
  );
}
