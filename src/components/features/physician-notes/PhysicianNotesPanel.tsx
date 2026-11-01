"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NOTE_MAX, cleanNote } from "@/features/physician-notes/notes";
import { sendPhysicianNote } from "@/features/physician-notes/server/actions";
import type { PhysicianNote } from "@/features/physician-notes/server/notes";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";

// The Note de la medic in the Fișa (ticket #92): what this Medic sent the
// Pacient, and a new one. 🔴 Two steps: write, then read it back and confirm.
// A Notă is never edited once sent; the patient reads it in the portal.

const ERRORS: Record<string, string> = {
  forbidden: "Doar medicul trimite note pacientului.",
  off: "Portalul pacientului nu este încă pornit.",
  invalid: `Nota trebuie să aibă între 1 și ${NOTE_MAX} de caractere.`,
  not_found: "Pacientul nu a fost găsit.",
};

export function PhysicianNotesPanel({ patientId, notes }: { patientId: string; notes: PhysicianNote[] }) {
  const [step, setStep] = React.useState<"closed" | "write" | "confirm">("closed");
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const body = cleanNote(text);

  const send = async () => {
    if (!body || busy) return;
    setBusy(true);
    const res = await sendPhysicianNote({ patientId, body });
    setBusy(false);
    if (res.ok) {
      notify.success("Nota a fost trimisă pacientului.");
      setText("");
      setStep("closed");
    } else {
      notify.error(ERRORS[res.error] ?? "Nota nu a putut fi trimisă.");
    }
  };

  return (
    <section className="grid gap-3" data-doc="note-medic">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Note pentru pacient</h3>
          <p className="text-sm text-muted-foreground">
            Apar în fișa pacientului din portal. Pacientul primește un email și o notificare, fără textul notei.
          </p>
        </div>
        {step === "closed" && (
          <NMButton
            size="sm"
            onClick={() => setStep("write")}
            hint="Scrieți o notă pe care pacientul o citește în portal"
          >
            Notă pentru pacient
          </NMButton>
        )}
      </div>

      {step === "write" && (
        <div className="grid gap-2 border border-border p-4">
          <label htmlFor="nota-medic" className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
            Textul notei
          </label>
          <textarea
            id="nota-medic"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            aria-invalid={text.length > NOTE_MAX || undefined}
            className="w-full resize-y rounded-none border border-border bg-card px-3 py-3 text-sm outline-none focus-visible:border-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring aria-invalid:border-destructive"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-muted-foreground">
              {text.length} / {NOTE_MAX}
            </span>
            <div className="flex gap-2">
              <NMButton
                size="sm"
                variant="ghost"
                onClick={() => setStep("closed")}
                hint="Închideți nota fără s-o trimiteți"
              >
                Renunță
              </NMButton>
              <NMButton
                size="sm"
                disabled={!body}
                onClick={() => setStep("confirm")}
                hint="Recitiți nota înainte s-o trimiteți"
                disabledHint="Scrieți întâi textul notei"
              >
                Continuă
              </NMButton>
            </div>
          </div>
        </div>
      )}

      {step === "confirm" && body && (
        <div className="grid gap-3 border-l-2 border-primary bg-surface-card p-4">
          <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">Necesită confirmarea dumneavoastră</span>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{body}</p>
          <p className="text-xs text-muted-foreground">Pacientul va vedea nota în portal. O notă trimisă nu se mai poate modifica.</p>
          <div className="flex gap-2">
            <NMButton
              size="sm"
              disabled={busy}
              onClick={() => void send()}
              hint="Pacientul primește un email și o notificare; nota nu se mai poate modifica"
            >
              {busy ? "Se trimite…" : "Trimite nota"}
            </NMButton>
            <NMButton
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setStep("write")}
              hint="Înapoi la text, ca să-l modificați"
            >
              Înapoi
            </NMButton>
          </div>
        </div>
      )}

      {notes.length > 0 && (
        <ul className="grid gap-px border border-border-muted bg-border-muted">
          {notes.map((n) => (
            <li key={n.id} className="grid gap-1 bg-card p-4">
              <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
                {formatAppTime(n.createdAt, "dd.MM.yyyy HH:mm")}
                {n.source === "assistant" ? " · din asistent" : ""}
              </span>
              <p className="whitespace-pre-wrap break-words text-sm">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
