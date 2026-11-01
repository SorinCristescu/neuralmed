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
  CARRIERS,
  CARRIER_LABELS,
  DEFAULT_NO_ANSWER_SECONDS,
  type Carrier,
} from "@/features/reception/carriers";
import {
  getReceptionSettings,
  getReceptionVoices,
  saveReceptionGreeting,
  saveReceptionSettings,
  saveReceptionVoice,
  type ReceptionSettings,
} from "@/features/reception/server/receptionActions";
import {
  DEFAULT_GENDER,
  findVoice,
  RECEPTION_VOICE_PREVIEW_TEXT,
  voicesByGender,
  type Voice,
  type VoiceGender,
} from "@/features/assistant/voices";
import { notify } from "@/lib/toast";

// Organizație → Recepție, the three subtabs that are the cabinet's phone
// line (7.8): Stare, Număr and Voce. Each form saves on its own; the
// subtab strip itself is ReceptionSubtabs.
//
// TWO numbers on purpose: the cabinet's own line (which it keeps at its
// carrier and edits here) and the NeuralMed number (which we provision and it
// cannot edit). The forwarding codes are what connect them — unanswered calls
// roll from the first to the second, so the assistant is a fallback and human
// reception keeps priority.

export type ReceptionData = {
  /** undefined while loading; null when there is nothing to show. */
  settings: ReceptionSettings | null | undefined;
  voices: Voice[] | null;
  failed: boolean;
  setSettings: (s: ReceptionSettings) => void;
};

/** Loaded once for the whole Recepție tab, so switching subtabs keeps the data. */
export function useReceptionData(): ReceptionData {
  const [settings, setSettings] = React.useState<ReceptionSettings | null | undefined>(undefined);
  const [voices, setVoices] = React.useState<Voice[] | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    // Load the two halves INDEPENDENTLY: the voice catalog does not depend on
    // the telephony row, so a cabinet with no telephony configured (or a
    // pending migration) must still be able to pick a voice rather than
    // staring at an empty tab.
    getReceptionSettings()
      .then(setSettings)
      .catch((err) => {
        console.error("[reception] settings load failed:", err);
        setFailed(true);
      });
    getReceptionVoices()
      .then(setVoices)
      .catch(() => setVoices([]));
  }, []);

  return { settings, voices, failed, setSettings };
}

export function ReceptionLoadError() {
  return (
    <p className="font-mono text-xs leading-relaxed text-amber-600 dark:text-amber-400">
      Setările de recepție nu au putut fi încărcate. Dacă tocmai s-a
      actualizat aplicația, este posibil ca migrarea bazei de date să nu fi
      fost aplicată încă.
    </p>
  );
}

/** Stare: is the Recepția AI live, and what is still missing. */
export function ReceptionStatus({ settings }: { settings: ReceptionSettings }) {
  return <StatusCard settings={settings} />;
}

type LineDraft = {
  phone: string;
  carrier: Carrier | "";
  seconds: string;
  transfer: string;
};

const lineOf = (settings: ReceptionSettings): LineDraft => ({
  phone: receptionPhoneDisplay(settings.realPhone),
  carrier: settings.carrier ?? "",
  seconds: String(settings.noAnswerSeconds),
  transfer: receptionPhoneDisplay(settings.transferPhone),
});

/** Număr: the cabinet's own line, the transfer number and the forwarding codes. */
export function ReceptionLineForm({
  settings,
  onSaved,
}: {
  settings: ReceptionSettings;
  onSaved: (s: ReceptionSettings) => void;
}) {
  const saved = lineOf(settings);
  const [line, setLine] = React.useState<LineDraft>(saved);
  const [saving, setSaving] = React.useState(false);
  const dirty =
    line.phone !== saved.phone ||
    line.carrier !== saved.carrier ||
    line.seconds !== saved.seconds ||
    line.transfer !== saved.transfer;
  // Demo: the line is a real cabinet's setting — shown, but locked.
  const editable = settings.canManage && !settings.demo;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !dirty || !editable) return;
    setSaving(true);
    try {
      const next = {
        realPhone: line.phone,
        carrier: line.carrier === "" ? null : (line.carrier as Carrier),
        greetingName: settings.greetingName,
        noAnswerSeconds: Number(line.seconds) || DEFAULT_NO_ANSWER_SECONDS,
        transferPhone: line.transfer,
      };
      const result = await saveReceptionSettings(next);
      if (!result.ok) {
        notify.error(result.error);
        return;
      }
      onSaved({ ...settings, ...next });
      notify.success("Numărul recepției a fost salvat.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-8">
      <CabinetLineFields settings={settings} line={line} onLine={setLine} editable={editable} />
      {settings.forwarding.length > 0 && <ForwardingCard settings={settings} />}
      {editable && <SaveButton dirty={dirty} saving={saving} />}
    </form>
  );
}

/** Voce: how the assistant introduces itself and the voice it speaks with. */
export function ReceptionVoiceForm({
  settings,
  voices,
  onSaved,
}: {
  settings: ReceptionSettings;
  voices: Voice[];
  onSaved: (s: ReceptionSettings) => void;
}) {
  // A stale voice id (no longer in the catalog) counts as "unset" so the
  // picker opens on a real option instead of an empty select.
  const savedVoice =
    settings.voiceId && voices.some((v) => v.voiceId === settings.voiceId) ? settings.voiceId : null;
  const [greeting, setGreeting] = React.useState(settings.greetingName);
  const [voiceId, setVoiceId] = React.useState<string>(
    savedVoice ?? voicesByGender(voices, DEFAULT_GENDER)[0]?.voiceId ?? voices[0]?.voiceId ?? "",
  );
  const [saving, setSaving] = React.useState(false);
  const greetingDirty = greeting !== settings.greetingName;
  const voiceDirty = voices.length > 0 && voiceId !== (savedVoice ?? "");
  const dirty = greetingDirty || voiceDirty;
  const editable = settings.canManage;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !dirty) return;
    setSaving(true);
    try {
      // Only what changed is written.
      let next = settings;
      if (greetingDirty) {
        const result = await saveReceptionGreeting({ greetingName: greeting });
        if (!result.ok) {
          notify.error(result.error);
          return;
        }
        next = { ...next, greetingName: greeting.trim() };
        onSaved(next);
      }
      if (voiceDirty) {
        const result = await saveReceptionVoice({ voiceId });
        if (!result.ok) {
          notify.error(result.error);
          return;
        }
        next = { ...next, voiceId };
        onSaved(next);
      }
      notify.success("Vocea recepției a fost salvată.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-8">
      <div className="grid max-w-md gap-2">
        <NMLabel htmlFor="greeting">Cum se prezintă asistentul</NMLabel>
        <p className="font-mono text-xs text-faint">Numele pe care îl spune când răspunde la telefon.</p>
        <NMInput
          id="greeting"
          placeholder="Cabinetul Dr. Popescu"
          maxLength={120}
          disabled={!editable}
          value={greeting}
          onChange={(e) => setGreeting(e.target.value)}
        />
      </div>
      {voices.length > 0 && (
        <ReceptionVoiceFields settings={settings} voices={voices} voiceId={voiceId} onVoiceId={setVoiceId} />
      )}
      {editable && <SaveButton dirty={dirty} saving={saving} />}
    </form>
  );
}

function SaveButton({ dirty, saving }: { dirty: boolean; saving: boolean }) {
  return (
    <div>
      {/* Matches the Asistent form's save: sm, content-width. */}
      <NMButton
        type="submit"
        size="sm"
        disabled={!dirty || saving}
        className="w-fit"
        data-doc="salveaza-receptie"
        hint="Recepția folosește noile setări de acum"
        disabledHint={saving ? "Se salvează…" : "Nu ați schimbat nimic încă"}
      >
        {saving ? "Se salvează…" : "Salvează"}
      </NMButton>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt>{label}</dt>
      <dd className="tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

function StatusCard({ settings }: { settings: ReceptionSettings }) {
  const live = settings.aiReceptionEnabled && settings.forwardingVerified;
  return (
    <div className="grid gap-3 border border-border-muted bg-surface-card p-4" data-doc="stare-receptie">
      <div className="flex items-center justify-between gap-3">
        <NMLabel>Starea recepției AI</NMLabel>
        <span
          className={`font-mono text-xs uppercase tracking-[0.04em] ${
            live
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-amber-600 dark:text-amber-400"
          }`}
        >
          {live ? "● Activă" : "○ În configurare"}
        </span>
      </div>
      <dl className="grid gap-1 font-mono text-xs text-muted-foreground">
        <Row label="Număr NeuralMed" value={settings.twilioNumber ?? "nealocat încă"} />
        <Row
          label="Redirecționare verificată"
          value={settings.forwardingVerified ? "da" : "nu"}
        />
      </dl>
      {!live && (
        <p className="font-mono text-xs leading-relaxed text-faint">
          Asistentul preia doar apelurile la care recepția umană nu răspunde.
          Devine activ după ce vă alocăm un număr NeuralMed și confirmăm
          redirecționarea de la operatorul dumneavoastră.
        </p>
      )}
    </div>
  );
}

// Controlled fields — the parent form owns the draft and the save.
function CabinetLineFields({
  settings,
  line,
  onLine,
  editable: lineEditable,
}: {
  settings: ReceptionSettings;
  line: LineDraft;
  onLine: (next: LineDraft) => void;
  editable: boolean;
}) {
  const { phone, carrier, seconds, transfer } = line;
  const setTransfer = (v: string) => onLine({ ...line, transfer: v });
  const setPhone = (v: string) => onLine({ ...line, phone: v });
  const setCarrier = (v: Carrier | "") => onLine({ ...line, carrier: v });
  const setSeconds = (v: string) => onLine({ ...line, seconds: v });

  return (
    <div className="grid gap-4">
      <div>
        <NMLabel htmlFor="real-phone">Numărul cabinetului</NMLabel>
        <p className="mt-1 font-mono text-xs text-faint">
          Numărul dumneavoastră actual, care rămâne la operator. Nu îl portăm
          niciodată — îl folosim doar ca să generăm codurile de redirecționare
          potrivite.
        </p>
        {settings.demo && (
          <p className="mt-2 font-mono text-xs leading-relaxed text-amber-600 dark:text-amber-400">
            În cabinetul demo, telefonul, operatorul și secundele fac parte din
            setările unui cabinet real și nu pot fi modificate. Numele cu care
            se prezintă asistentul și vocea lui se schimbă la Voce — le veți
            auzi când sunați la recepția demo.
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <NMLabel htmlFor="real-phone">Telefon</NMLabel>
          <NMInput
            id="real-phone"
            data-doc="telefon-cabinet"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0722 123 456"
            disabled={!lineEditable}
            value={phone}
            onChange={(e) => setPhone(formatRoPhone(e.target.value))}
          />
        </div>

        <div className="grid gap-2">
          <NMLabel htmlFor="carrier">Operator</NMLabel>
          <NMSelect
            value={carrier}
            onValueChange={(v) => setCarrier(v as Carrier)}
            disabled={!lineEditable}
          >
            <NMSelectTrigger id="carrier" aria-label="Operator" data-doc="operator-receptie">
              <NMSelectValue placeholder="Alegeți operatorul" />
            </NMSelectTrigger>
            <NMSelectContent>
              {CARRIERS.map((c) => (
                <NMSelectItem key={c} value={c}>
                  {CARRIER_LABELS[c]}
                </NMSelectItem>
              ))}
            </NMSelectContent>
          </NMSelect>
        </div>

        <div className="grid gap-2">
          <NMLabel htmlFor="no-answer">Secunde până la redirecționare</NMLabel>
          <NMInput
            id="no-answer"
            inputMode="numeric"
            disabled={!lineEditable}
            value={seconds}
            onChange={(e) => setSeconds(e.target.value.replace(/\D/g, "").slice(0, 3))}
          />
        </div>

        <div className="grid gap-2 sm:col-span-2">
          <NMLabel htmlFor="transfer-phone">Transfer la un om: mobilul asistentei</NMLabel>
          <p className="font-mono text-xs text-faint">
            Când pacientul cere un om, în program, asistentul îl transferă pe acest număr. Dacă nu răspunde nimeni în 20
            de secunde, ia un mesaj. Gol = fără transfer, doar mesaj.
          </p>
          <NMInput
            id="transfer-phone"
            inputMode="tel"
            placeholder="0722 123 456"
            disabled={!lineEditable}
            value={transfer}
            onChange={(e) => setTransfer(formatRoPhone(e.target.value))}
          />
        </div>
      </div>

    </div>
  );
}

function ForwardingCard({ settings }: { settings: ReceptionSettings }) {
  return (
    <div className="grid gap-3" data-doc="coduri-redirectionare">
      <div>
        <NMLabel>Coduri de redirecționare</NMLabel>
        <p className="mt-1 font-mono text-xs text-faint">
          Formați aceste coduri de pe telefonul cabinetului. Primul este cel
          esențial: trimite spre asistent doar apelurile la care nu răspundeți.
        </p>
      </div>
      <ul className="grid gap-2">
        {settings.forwarding.map((c) => (
          <li
            key={c.key}
            className="grid gap-1 border border-border-muted bg-surface-card p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
                {c.label}
              </span>
              <code className="text-sm tabular-nums">{c.code}</code>
            </div>
            {c.note && (
              <p className="font-mono text-[0.7rem] leading-relaxed text-faint">
                {c.note}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="font-mono text-xs leading-relaxed text-amber-600 dark:text-amber-400">
        Atenție: operatorul poate taxa segmentul redirecționat al apelului.
        Verificați condițiile din abonamentul dumneavoastră.
      </p>
    </div>
  );
}

// Controlled field — the parent form owns the chosen voice and the save.
function ReceptionVoiceFields({
  settings,
  voices,
  voiceId,
  onVoiceId,
}: {
  settings: ReceptionSettings;
  voices: Voice[];
  voiceId: string;
  onVoiceId: (voiceId: string) => void;
}) {
  const [gender, setGender] = React.useState<VoiceGender>(
    findVoice(voices, voiceId)?.gender ?? DEFAULT_GENDER,
  );
  const [previewing, setPreviewing] = React.useState(false);

  const audioRef = React.useRef<HTMLAudioElement>(null);
  const urlRef = React.useRef<string | null>(null);

  const options = voicesByGender(voices, gender);
  const selected = findVoice(voices, voiceId);
  const editable = settings.canManage;
  const setVoiceId = onVoiceId;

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
        // The reception sample is patient-facing and admin-gated — see the
        // route's two variants.
        body: JSON.stringify({ voiceId, variant: "reception" }),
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
            data-doc="asculta-vocea-receptie"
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
          &ldquo;{RECEPTION_VOICE_PREVIEW_TEXT}&rdquo;
        </p>
        {/* sr-only, not `hidden`: a translation extension injects an
            unlayered .hidden that outranks Tailwind's utility. */}
        <audio ref={audioRef} className="sr-only" />
      </div>
    </div>
  );
}
