"use client";

import * as React from "react";

import { commitProposal } from "@/features/assistant/server/confirmActions";
import type { Proposal } from "@/features/assistant/server/tools.write";
import { NMButton } from "@/components/nm/button";
import { notify } from "@/lib/toast";

// 🔴 The confirmation card (TASK-103). The agent produced a proposal;
// NOTHING commits until the physician clicks. One-shot: after a successful
// commit (or an explicit dismissal) the card locks.

const KIND_LABEL: Record<Proposal["kind"], string> = {
  booking: "Programare propusă",
  reschedule: "Reprogramare propusă",
  cancellation: "Anulare propusă",
  physician_note: "Notă de la medic propusă",
};

export function ConfirmCard({ proposal }: { proposal: Proposal }) {
  const [state, setState] = React.useState<"open" | "busy" | "done" | "dismissed">(
    "open",
  );

  const confirm = () => {
    if (state !== "open") return;
    setState("busy");
    void commitProposal({ proposal })
      .then((res) => {
        if (res.ok) {
          setState("done");
          notify.success("Acțiunea a fost efectuată.");
        } else {
          setState("open");
          notify.error(res.error);
        }
      })
      .catch(() => {
        setState("open");
        notify.error("Acțiunea nu a putut fi efectuată.");
      });
  };

  return (
    <div className="grid gap-2 border-l-2 border-primary bg-surface-card p-3">
      <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
        {KIND_LABEL[proposal.kind]} — necesită confirmarea dumneavoastră
      </span>
      <p className="text-sm">{proposal.summary}</p>
      {proposal.kind === "physician_note" && (
        <>
          <p className="whitespace-pre-wrap break-words border border-border-muted bg-card p-3 text-sm leading-relaxed">{proposal.body}</p>
          <p className="text-xs text-muted-foreground">Pacientul o va vedea în portal. O notă trimisă nu se mai poate modifica.</p>
        </>
      )}
      {state === "done" ? (
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-success">
          Confirmat ✓
        </span>
      ) : state === "dismissed" ? (
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Renunțat
        </span>
      ) : (
        <div className="flex gap-2">
          <NMButton size="sm" disabled={state === "busy"} onClick={confirm}>
            {state === "busy" ? "Se execută…" : "Confirmă"}
          </NMButton>
          <NMButton
            size="sm"
            variant="ghost"
            disabled={state === "busy"}
            onClick={() => setState("dismissed")}
          >
            Renunță
          </NMButton>
        </div>
      )}
    </div>
  );
}
