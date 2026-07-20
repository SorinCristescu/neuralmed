"use client";

import * as React from "react";

import type { ForwardingCode } from "@/features/voice/server/forwarding";
import { notify } from "@/lib/toast";

// Carrier forwarding codes with copy-to-clipboard (TASK-075). The practice
// dials these from its own phone to route unanswered calls to NeuralMed.

export function ForwardingCard({
  voiceNumber,
  codes,
}: {
  voiceNumber: string | null;
  codes: ForwardingCode[];
}) {
  const copy = (code: string) => {
    void navigator.clipboard
      ?.writeText(code)
      .then(() => notify.success("Cod copiat."))
      .catch(() => notify.error("Copierea nu a reușit."));
  };

  if (!voiceNumber) {
    return (
      <p className="border border-border-muted bg-warning/10 p-3 font-mono text-[11px] uppercase tracking-[0.04em] text-warning">
        Numărul vocal NeuralMed nu a fost încă alocat. Contactați echipa
        NeuralMed pentru activare.
      </p>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Numărul vocal NeuralMed
        </span>
        <span className="text-lg font-medium tabular-nums">{voiceNumber}</span>
      </div>

      <p className="text-sm text-muted-foreground">
        Formați codul de mai jos de pe telefonul cabinetului pentru a redirecționa
        apelurile la care nu răspundeți către asistentul vocal. Instrucțiuni
        complete pe operator în runbook-ul de forwarding.
      </p>

      <ul className="grid gap-px overflow-hidden border border-border-muted bg-border-muted">
        {codes.map((c) => (
          <li
            key={c.key}
            className="flex flex-wrap items-center justify-between gap-3 bg-card p-4"
          >
            <span className="text-sm">{c.label}</span>
            <div className="flex items-center gap-2">
              <code className="bg-surface-deep px-2 py-1 font-mono text-sm tabular-nums">
                {c.code}
              </code>
              <button
                onClick={() => copy(c.code)}
                className="border border-border px-3 py-1.5 text-xs font-medium hover:bg-primary hover:text-white"
              >
                Copiază
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
