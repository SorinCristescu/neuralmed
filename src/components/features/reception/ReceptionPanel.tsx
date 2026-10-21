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

// Organizație → Recepție.
//
// TWO numbers on purpose: the cabinet's own line (which it keeps at its
// carrier and edits here) and the NeuralMed number (which we provision and it
// cannot edit). The forwarding codes are what connect them — unanswered calls
// roll from the first to the second, so the assistant is a fallback and human
// reception keeps priority.

export function ReceptionPanel() {
  const [settings, setSettings] = React.useState<ReceptionSettings | null | undefined>(
    undefined,
  );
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

  if (failed) {
    return (
      <p className="font-mono text-xs leading-relaxed text-amber-600 dark:text-amber-400">
        Setările de recepție nu au putut fi încărcate. Dacă tocmai s-a
        actualizat aplicația, este posibil ca migrarea bazei de date să nu fi
        fost aplicată încă.
      </p>
    );
  }
  if (settings === undefined || voices === null) return null; // loading
  if (settings === null) return null;

  return (
    <ReceptionForm settings={settings} voices={voices} onSaved={setSettings} />
  );
}

type LineDraft = {
  phone: string;
  carrier: Carrier | "";
  greeting: string;
  seconds: string;
  transfer: string;
};

// ONE form for the whole reception setup — line details and voice save
// together under a single button. They are two server actions because they
// write different columns, but that is an implementation detail: a user who
// changed the greeting AND the voice should not have to discover a second
// button to keep half their work.
function ReceptionForm({
  settings,
  voices,
  onSaved,
}: {
  settings: ReceptionSettings;
  voices: Voice[];
  onSaved: (s: ReceptionSettings) => void;
}) {
  const savedLine: LineDraft = {
    phone: receptionPhoneDisplay(settings.realPhone),
    carrier: settings.carrier ?? "",
    greeting: settings.greetingName,
    seconds: String(settings.noAnswerSeconds),
    transfer: receptionPhoneDisplay(settings.transferPhone),
  };
  // A stale voice id (no longer in the catalog) counts as "unset" so the
  // picker opens on a real option instead of an empty select.
  const savedVoice =
    settings.voiceId && voices.some((v) => v.voiceId === settings.voiceId)
      ? settings.voiceId
      : null;

  const [line, setLine] = React.useState<LineDraft>(savedLine);
  const [voiceId, setVoiceId] = React.useState<string>(
    savedVoice ??
      voicesByGender(voices, DEFAULT_GENDER)[0]?.voiceId ??
      voices[0]?.voiceId ??
      "",
  );
  const [saving, setSaving] = React.useState(false);

  const lineDirty =
    line.phone !== savedLine.phone ||
    line.carrier !== savedLine.carrier ||
    line.greeting !== savedLine.greeting ||
    line.seconds !== savedLine.seconds ||
    line.transfer !== savedLine.transfer;
  const voiceDirty = voices.length > 0 && voiceId !== (savedVoice ?? "");
  const dirty = lineDirty || voiceDirty;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !dirty) return;
    setSaving(true);
    try {
      // Only what actually changed is written, so saving a voice cannot
      // re-submit (and re-validate) an untouched phone number.
      if (lineDirty && settings.demo) {
        // Demo: only the greeting is editable; the line stays untouched.
        const result = await saveReceptionGreeting({ greetingName: line.greeting });
        if (!result.ok) {
          notify.error(result.error);
          return;
        }
        onSaved({ ...settings, greetingName: line.greeting.trim() });
      } else if (lineDirty) {
        const next = {
          realPhone: line.phone,
          carrier: line.carrier === "" ? null : (line.carrier as Carrier),
          greetingName: line.greeting,
          noAnswerSeconds: Number(line.seconds) || DEFAULT_NO_ANSWER_SECONDS,
          transferPhone: line.transfer,
        };
        const result = await saveReceptionSettings(next);
        if (!result.ok) {
          notify.error(result.error);
          return;
        }
        onSaved({ ...settings, ...next });
      }
      if (voiceDirty) {
        const result = await saveReceptionVoice({ voiceId });
        if (!result.ok) {
          notify.error(result.error);
          return;
        }
        onSaved({ ...settings, voiceId });
      }
      notify.success("Setările recepției au fost salvate.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-8">
      <StatusCard settings={settings} />
      <CabinetLineFields settings={settings} line={line} onLine={setLine} />
      {settings.forwarding.length > 0 && <ForwardingCard settings={settings} />}
      {voices.length > 0 && (
        <ReceptionVoiceFields
          settings={settings}
          voices={voices}
          voiceId={voiceId}
          onVoiceId={setVoiceId}
        />
      )}
      {settings.canManage && (
        <div>
          {/* Matches the Asistent form's save: sm, content-width. */}
          <NMButton
            type="submit"
            size="sm"
            disabled={!dirty || saving}
            className="w-fit"
            data-doc="salveaza-receptie"
          >
            {saving ? "Se salvează…" : "Salvează"}
          </NMButton>
        </div>
      )}
    </form>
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
}: {
  settings: ReceptionSettings;
  line: LineDraft;
  onLine: (next: LineDraft) => void;
}) {
  const editable = settings.canManage;
  // Demo: the line is a real cabinet's setting — shown, but locked.
  const lineEditable = editable && !settings.demo;
  const { phone, carrier, greeting, seconds, transfer } = line;
  const setTransfer = (v: string) => onLine({ ...line, transfer: v });
  const setPhone = (v: string) => onLine({ ...line, phone: v });
  const setCarrier = (v: Carrier | "") => onLine({ ...line, carrier: v });
  const setGreeting = (v: string) => onLine({ ...line, greeting: v });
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
            setările unui cabinet real și nu pot fi modificate. Puteți schimba
            numele cu care se prezintă asistentul și vocea lui — le veți auzi
            când sunați la recepția demo.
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
          <NMLabel htmlFor="greeting">Cum se prezintă asistentul</NMLabel>
          <NMInput
            id="greeting"
            placeholder="Cabinetul Dr. Popescu"
            maxLength={120}
            disabled={!editable}
            value={greeting}
            onChange={(e) => setGreeting(e.target.value)}
          />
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
