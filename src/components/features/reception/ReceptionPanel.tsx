"use client";

import * as React from "react";
import { Loader2, Volume2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { formatRoPhone } from "@/features/platform/demoSchema";
import { receptionPhoneDisplay } from "@/features/reception/phone";
import {
  getReceptionSettings,
  getReceptionVoices,
  saveReceptionPhone,
  saveReceptionVoice,
  type ReceptionSettings,
} from "@/features/reception/server/receptionActions";
import {
  DEFAULT_GENDER,
  findVoice,
  VOICE_PREVIEW_TEXT,
  voicesByGender,
  type Voice,
  type VoiceGender,
} from "@/features/assistant/voices";
import { notify } from "@/lib/toast";

// Organizație → Recepție. One number serves WhatsApp and phone; the voice is
// what the phone agent speaks in. Mirrors the per-doctor picker in Profile →
// Preferințe, but practice-scoped and admin-gated.

export function ReceptionPanel() {
  const [settings, setSettings] = React.useState<ReceptionSettings | null | undefined>(
    undefined,
  );
  const [voices, setVoices] = React.useState<Voice[] | null>(null);

  React.useEffect(() => {
    Promise.all([getReceptionSettings(), getReceptionVoices()]).then(([s, vs]) => {
      setSettings(s);
      setVoices(vs);
    });
  }, []);

  if (settings === undefined || voices === null) return null; // loading
  if (settings === null) return null;

  return (
    <div className="grid gap-8">
      <PhoneCard settings={settings} onSaved={setSettings} />
      {voices.length > 0 && (
        <ReceptionVoicePicker settings={settings} voices={voices} />
      )}
    </div>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`font-mono text-xs uppercase tracking-[0.04em] ${
        active ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"
      }`}
    >
      {active ? "● Activ" : "○ În așteptare"}
    </span>
  );
}

function PhoneCard({
  settings,
  onSaved,
}: {
  settings: ReceptionSettings;
  onSaved: (s: ReceptionSettings) => void;
}) {
  const [value, setValue] = React.useState(receptionPhoneDisplay(settings.phone));
  const [saving, setSaving] = React.useState(false);
  const editable = settings.canManage;
  const dirty = value !== receptionPhoneDisplay(settings.phone);

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      const result = await saveReceptionPhone({ phone: value });
      if (!result.ok) {
        notify.error(result.error);
        return;
      }
      // Saving a new number always resets it to pending — it cannot already
      // be provisioned in Twilio.
      onSaved({ ...settings, phone: result.phone, active: false });
      setValue(receptionPhoneDisplay(result.phone));
      notify.success("Numărul de recepție a fost salvat.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div>
        <div className="flex items-center justify-between gap-3">
          <NMLabel htmlFor="reception-phone">Număr de recepție</NMLabel>
          <StatusBadge active={settings.active} />
        </div>
        <p className="mt-1 font-mono text-xs text-faint">
          Numărul pe care pacienții sună și scriu pe WhatsApp. Un singur număr
          pentru ambele canale.
        </p>
      </div>

      <div className="grid gap-2 sm:max-w-xs">
        <NMInput
          id="reception-phone"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0722 123 456"
          disabled={!editable}
          value={value}
          onChange={(e) => setValue(formatRoPhone(e.target.value))}
        />
      </div>

      {!settings.active && settings.phone && (
        <p className="font-mono text-xs leading-relaxed text-amber-600 dark:text-amber-400">
          Recepția este inactivă până când numărul este activat de echipa
          NeuralMed în Twilio. Până atunci apelurile și mesajele nu ajung la
          asistent.
        </p>
      )}

      {editable && (
        <div>
          <NMButton type="button" disabled={!dirty || saving} onClick={save}>
            {saving ? "Se salvează…" : "Salvează numărul"}
          </NMButton>
        </div>
      )}
    </div>
  );
}

function ReceptionVoicePicker({
  settings,
  voices,
}: {
  settings: ReceptionSettings;
  voices: Voice[];
}) {
  const savedVoice =
    settings.voiceId && voices.some((v) => v.voiceId === settings.voiceId)
      ? settings.voiceId
      : null;
  const savedGender = findVoice(voices, savedVoice)?.gender ?? DEFAULT_GENDER;

  const [gender, setGender] = React.useState<VoiceGender>(savedGender);
  const [voiceId, setVoiceId] = React.useState<string>(
    savedVoice ?? voicesByGender(voices, savedGender)[0]?.voiceId ?? voices[0].voiceId,
  );
  const [saved, setSaved] = React.useState<string | null>(savedVoice);
  const [saving, setSaving] = React.useState(false);
  const [previewing, setPreviewing] = React.useState(false);

  const audioRef = React.useRef<HTMLAudioElement>(null);
  const urlRef = React.useRef<string | null>(null);

  const options = voicesByGender(voices, gender);
  const selected = findVoice(voices, voiceId);
  const editable = settings.canManage;
  const dirty = voiceId !== (saved ?? "");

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
      const result = await saveReceptionVoice({ voiceId });
      if (!result.ok) {
        notify.error(result.error);
        return;
      }
      setSaved(voiceId);
      notify.success("Vocea recepției a fost salvată.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div>
        <NMLabel>Vocea recepției</NMLabel>
        <p className="mt-1 font-mono text-xs text-faint">
          Vocea cu care asistentul răspunde la telefon. Ascultați o mostră
          înainte de a salva.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <NMLabel htmlFor="reception-voice-gender">Gen vocal</NMLabel>
          <NMSelect
            value={gender}
            onValueChange={(v) => onGender(v as VoiceGender)}
            disabled={!editable}
          >
            <NMSelectTrigger id="reception-voice-gender" aria-label="Gen vocal">
              <NMSelectValue />
            </NMSelectTrigger>
            <NMSelectContent>
              <NMSelectItem value="female">Feminină</NMSelectItem>
              <NMSelectItem value="male">Masculină</NMSelectItem>
            </NMSelectContent>
          </NMSelect>
        </div>

        <div className="grid gap-2">
          <NMLabel htmlFor="reception-voice-name">Voce</NMLabel>
          <NMSelect value={voiceId} onValueChange={setVoiceId} disabled={!editable}>
            <NMSelectTrigger id="reception-voice-name" aria-label="Voce">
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

      {editable && (
        <div>
          <NMButton type="button" disabled={!dirty || saving} onClick={save}>
            {saving ? "Se salvează…" : "Salvează vocea"}
          </NMButton>
        </div>
      )}
    </div>
  );
}
