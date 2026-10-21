"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import {
  getReceptionEditor,
  publishReceptionConfigAction,
  restoreReceptionVersionAction,
  saveReceptionDraftAction,
  type ReceptionEditor,
} from "@/features/reception-lab/server/configActions";
import type { ReceptionConfig, ReceptionPhrases } from "@/features/reception/config/schema";
import { notify } from "@/lib/toast";

// Configurare recepție → Configurare. The draft holds only what differs from
// the code; every field shows its effective text and can go back to the code
// text. Autosaved; "Publică" makes the draft the live version for every call
// from the next call on (≤ 30 s per server instance). Test the draft first in
// the Test tab with "Rulează: ciorna".

const PLACEHOLDERS = ["practiceName", "nowLocal", "identity", "hoursNote", "visitTypes", "providers", "appointments"];

const PHRASES: { key: keyof ReceptionPhrases; label: string; hint: string }[] = [
  { key: "emergency", label: "Urgență", hint: "Rostită de cod la cuvintele de urgență. Trebuie să conțină 112." },
  { key: "handoff", label: "Predare către un coleg", hint: "Când recepționerul nu poate rezolva sau pacientul cere un om." },
  { key: "fallback", label: "Eroare", hint: "Când o replică eșuează (după reîncercarea pe modelul mai puternic)." },
  { key: "decline", label: "Refuz la confirmare", hint: "Când pacientul spune „nu” la citirea programării." },
];

const STILL_IN_CODE = [
  "Frazele de umplutură și de tăcere („Un moment să verific calendarul”, „Mai sunteți acolo?”), compilate în serviciul de voce.",
  "Cuvintele care înseamnă „da” și „nu” la confirmare (reconfirm.ts).",
  "Textele de citire ale programării, mutării și anulării (staging.ts).",
  "Lista de cuvinte de urgență (se editează per cabinet, în Recepție).",
];

export function ReceptionConfigEditor() {
  const [editor, setEditor] = React.useState<ReceptionEditor | null | undefined>(undefined);
  const [draft, setDraft] = React.useState<ReceptionConfig>({});
  const [updatedAt, setUpdatedAt] = React.useState("");
  const [issues, setIssues] = React.useState<string[]>([]);
  const [status, setStatus] = React.useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [note, setNote] = React.useState("");
  const [publishing, setPublishing] = React.useState(false);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    getReceptionEditor().then((e) => {
      if (!live) return;
      setEditor(e);
      if (e) {
        setDraft(e.draft);
        setUpdatedAt(e.updatedAt);
        setIssues(e.issues);
        setStatus("saved");
      }
    });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  // Autosave, debounced.
  React.useEffect(() => {
    if (status !== "dirty") return;
    const t = setTimeout(async () => {
      setStatus("saving");
      try {
        const res = await saveReceptionDraftAction(draft, updatedAt);
        if (res.ok) {
          setUpdatedAt(res.updatedAt);
          setIssues(res.issues);
          setStatus("saved");
        } else {
          setStatus("error");
          notify.error(res.message);
        }
      } catch {
        // A server failure must not leave the page on "se salvează…" forever.
        setStatus("error");
        notify.error("Ciorna nu a putut fi salvată. Reîncercați.");
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [draft, status, updatedAt]);

  if (editor === undefined) {
    return <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Se încarcă configurația…</p>;
  }
  if (editor === null) return <p className="font-mono text-xs text-faint">Acces doar pentru administratorii platformei.</p>;
  const d = editor.defaults;

  // Store only differences from the code text; equal-to-default removes the override.
  function setField<K extends keyof ReceptionConfig>(key: K, value: ReceptionConfig[K] | undefined, def: unknown) {
    setDraft((cur) => {
      const next = { ...cur };
      if (value === undefined || value === def || value === "") delete next[key];
      else next[key] = value;
      return next;
    });
    setStatus("dirty");
  }
  function setPhrase(key: keyof ReceptionPhrases, value: string) {
    setDraft((cur) => {
      const phrases = { ...(cur.phrases ?? {}) };
      if (!value.trim() || value === d.phrases[key]) delete phrases[key];
      else phrases[key] = value;
      const { phrases: _old, ...rest } = cur;
      void _old;
      return Object.keys(phrases).length === 0 ? rest : { ...rest, phrases };
    });
    setStatus("dirty");
  }

  async function publish() {
    setPublishing(true);
    try {
      const res = await publishReceptionConfigAction(note.trim() || null);
      if (!res.ok) {
        notify.error(res.issues?.length ? res.issues.join(" ") : res.message);
        return;
      }
      notify.success(`Versiunea ${res.version} e activă de la următorul apel.`);
      setNote("");
      setReloadKey((k) => k + 1);
    } finally {
      setPublishing(false);
    }
  }

  async function restore(id: string, version: number) {
    const res = await restoreReceptionVersionAction(id);
    if (!res.ok) {
      notify.error(res.message);
      return;
    }
    notify.success(`Versiunea ${version} a fost copiată în ciornă. Publicați ca să devină activă.`);
    setReloadKey((k) => k + 1);
  }

  const overrides = Object.keys(draft).length;
  return (
    <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
      <div className="grid content-start gap-6">
        <p className="font-mono text-xs leading-relaxed text-muted-foreground">
          Ciorna conține doar ce diferă de textul din cod ({overrides} {overrides === 1 ? "câmp modificat" : "câmpuri modificate"}).
          Testați ciorna în tab-ul Test cu „Rulează: ciorna”, apoi publicați. ·{" "}
          {status === "saving" ? "se salvează…" : status === "dirty" ? "modificări nesalvate" : status === "error" ? "nesalvat" : "salvat"}
        </p>

        <Field label="Model" changed={draft.model !== undefined} onReset={() => setField("model", undefined, d.model)}>
          <select
            aria-label="Model"
            value={draft.model ?? d.model}
            onChange={(e) => setField("model", e.target.value as ReceptionConfig["model"], d.model)}
            className="border border-border-muted bg-background px-2 py-2 font-mono text-xs"
          >
            {[...new Set([d.model, ...editor.models])].map((m) => (
              <option key={m} value={m}>
                {m}
                {m === d.model ? " (implicit)" : ""}
              </option>
            ))}
          </select>
        </Field>

        <Field
          label="Predare către un om după câte replici eșuate"
          changed={draft.failedTurnsBeforeHandoff !== undefined}
          onReset={() => setField("failedTurnsBeforeHandoff", undefined, d.failedTurnsBeforeHandoff)}
        >
          <NMInput
            type="number"
            min={1}
            max={5}
            className="w-24"
            value={draft.failedTurnsBeforeHandoff ?? d.failedTurnsBeforeHandoff}
            onChange={(e) =>
              setField("failedTurnsBeforeHandoff", Number(e.target.value) || undefined, d.failedTurnsBeforeHandoff)
            }
          />
        </Field>

        <Field
          label="Salutul (rostit de cod, înainte de orice)"
          hint="Trebuie să conțină {{greetingName}} și să spună că e un asistent automat (AI Act)."
          changed={draft.openingLine !== undefined}
          onReset={() => setField("openingLine", undefined, d.openingLine)}
        >
          <TextArea rows={3} value={draft.openingLine ?? d.openingLine} onChange={(v) => setField("openingLine", v, d.openingLine)} />
        </Field>

        {PHRASES.map((p) => (
          <Field
            key={p.key}
            label={`Frază: ${p.label}`}
            hint={p.hint}
            changed={draft.phrases?.[p.key] !== undefined}
            onReset={() => setPhrase(p.key, "")}
          >
            <TextArea rows={2} value={draft.phrases?.[p.key] ?? d.phrases[p.key]} onChange={(v) => setPhrase(p.key, v)} />
          </Field>
        ))}

        <Field
          label="Reguli pentru canalul vocal (adăugate după prompt)"
          changed={draft.voiceAddendum !== undefined}
          onReset={() => setField("voiceAddendum", undefined, d.voiceAddendum)}
        >
          <TextArea rows={8} value={draft.voiceAddendum ?? d.voiceAddendum} onChange={(v) => setField("voiceAddendum", v, d.voiceAddendum)} />
        </Field>

        <Field
          label="Promptul de bază"
          hint={`Câmpurile între acolade se completează la fiecare replică: ${PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}`}
          changed={draft.basePrompt !== undefined}
          onReset={() => setField("basePrompt", undefined, d.basePrompt)}
        >
          <TextArea rows={24} value={draft.basePrompt ?? d.basePrompt} onChange={(v) => setField("basePrompt", v, d.basePrompt)} />
        </Field>
      </div>

      <aside className="grid content-start gap-4">
        <section className="border border-border-muted p-4">
          <h2 className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Publicare</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            Activă acum: {editor.activeVersion ? `versiunea ${editor.activeVersion}` : "textul din cod (nicio versiune publicată)"}
          </p>
          {issues.length > 0 && (
            <ul className="mb-3 space-y-1 text-xs text-amber-600 dark:text-amber-400">
              {issues.map((i) => (
                <li key={i}>· {i}</li>
              ))}
            </ul>
          )}
          <NMLabel htmlFor="publish-note">Notă (opțional)</NMLabel>
          <NMInput id="publish-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="ce s-a schimbat" />
          <NMButton
            className="mt-3 w-full"
            size="sm"
            onClick={publish}
            disabled={publishing || status !== "saved" || issues.length > 0}
          >
            {publishing ? "Se publică…" : "Publică ciorna"}
          </NMButton>
        </section>

        <section className="border border-border-muted p-4">
          <h2 className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Versiuni</h2>
          {editor.versions.length === 0 ? (
            <p className="text-xs text-faint">Nicio versiune publicată încă.</p>
          ) : (
            <ul className="space-y-2">
              {editor.versions.map((v) => (
                <li key={v.id} className="flex items-start justify-between gap-2 text-xs">
                  <span>
                    <b>v{v.version}</b>
                    {v.version === editor.activeVersion ? " · activă" : ""} ·{" "}
                    {new Date(v.createdAt).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short" })}
                    {v.note ? <span className="block text-muted-foreground">{v.note}</span> : null}
                  </span>
                  <button type="button" className="shrink-0 underline" onClick={() => restore(v.id, v.version)}>
                    în ciornă
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="border border-border-muted p-4">
          <h2 className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Rămân deocamdată în cod
          </h2>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {STILL_IN_CODE.map((x) => (
              <li key={x}>· {x}</li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

function Field({
  label,
  hint,
  changed,
  onReset,
  children,
}: {
  label: string;
  hint?: string;
  changed: boolean;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-3">
        <NMLabel>
          {label}
          {changed && <span className="ml-2 border border-primary px-1 font-mono text-[10px] text-primary-strong">modificat</span>}
        </NMLabel>
        {changed && (
          <button type="button" className="font-mono text-[11px] underline" onClick={onReset}>
            revino la textul din cod
          </button>
        )}
      </div>
      {hint && <p className="font-mono text-[11px] leading-relaxed text-faint">{hint}</p>}
      {children}
    </div>
  );
}

function TextArea({ value, onChange, rows }: { value: string; onChange: (v: string) => void; rows: number }) {
  return (
    <textarea
      rows={rows}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full border border-border-muted bg-background p-3 font-mono text-xs leading-relaxed"
    />
  );
}
