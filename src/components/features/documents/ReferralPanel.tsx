"use client";

import * as React from "react";

import {
  confirmReferral,
  draftReferral,
} from "@/features/documents/server/actions";
import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel, NMTextarea } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// Referral letters (TASK-088), on the CONFIRMED visit surface. The 🔴
// contract in UI form: generate → the draft lands in an EDITABLE textarea →
// the physician confirms THEIR text → only then does a PDF exist.

type ExistingReferral = {
  id: string;
  recipient: string;
  status: string;
};

export function ReferralPanel({
  visitId,
  existing,
}: {
  visitId: string;
  existing: ExistingReferral[];
}) {
  const [recipient, setRecipient] = React.useState("");
  const [draft, setDraft] = React.useState<{ id: string; body: string } | null>(
    null,
  );
  const [busy, setBusy] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState<string | null>(null);

  async function handleDraft(e: React.FormEvent) {
    e.preventDefault();
    if (busy || recipient.trim().length < 2) return;
    setBusy(true);
    try {
      const result = await draftReferral({ visitId, recipient: recipient.trim() });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setDraft({ id: result.data.referralId, body: result.data.body });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const result = await confirmReferral({
        referralId: draft.id,
        body: draft.body,
        recipient: recipient.trim(),
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setConfirmed(draft.id);
      setDraft(null);
      notify.success("Scrisoarea a fost confirmată.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-4 border border-border-muted bg-card p-6" data-doc="sectiune-trimitere">
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Scrisoare de trimitere
        </h2>
        <p className="text-sm text-muted-foreground">
          NeuralMed schițează textul din nota confirmată — dumneavoastră îl
          editați și îl semnați. Nimic nu pleacă neconfirmat.
        </p>
      </div>

      {(existing.length > 0 || confirmed) && (
        <ul className="grid gap-1">
          {confirmed && (
            <li className="flex items-center justify-between text-sm">
              <span>{recipient}</span>
              <a
                href={`/referrals/${confirmed}/pdf`}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4"
              >
                Descarcă PDF
              </a>
            </li>
          )}
          {existing.map((r) => (
            <li key={r.id} className="flex items-center justify-between text-sm">
              <span>
                {r.recipient}
                {r.status === "draft" && (
                  <span className="text-faint"> · schiță neconfirmată</span>
                )}
              </span>
              {(r.status === "confirmed" || r.status === "issued") && (
                <a
                  href={`/referrals/${r.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-4"
                >
                  Descarcă PDF
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      {draft ? (
        <div className="grid gap-3">
          <div className="grid gap-1">
            <NMLabel htmlFor="referral-body">
              Textul scrisorii — editați înainte de confirmare
            </NMLabel>
            <NMTextarea
              id="referral-body"
              rows={12}
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            />
          </div>
          <div className="flex gap-2">
            <NMButton
              onClick={handleConfirm}
              disabled={busy || draft.body.trim().length < 20}
              hint="Scrisoarea devine document emis în fișă"
              disabledHint={busy ? "Se confirmă…" : "Textul scrisorii e prea scurt"}
            >
              {busy ? "Se confirmă…" : "Confirm scrisoarea"}
            </NMButton>
            <NMButton
              variant="ghost"
              onClick={() => setDraft(null)}
              disabled={busy}
              hint="Schița se pierde; nimic nu se emite"
            >
              Renunță
            </NMButton>
          </div>
        </div>
      ) : (
        <form onSubmit={handleDraft} className="flex items-end gap-2">
          <div className="grid flex-1 gap-1">
            <NMLabel htmlFor="referral-recipient">
              Către (specialitate / medic / clinică)
            </NMLabel>
            <NMInput
              id="referral-recipient"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="ex.: Cardiologie — Spitalul Județean"
              maxLength={160}
            />
          </div>
          <NMButton
            type="submit"
            disabled={busy || recipient.trim().length < 2}
            hint="AI-ul scrie o schiță din nota consultației; o citiți și o corectați"
            disabledHint={busy ? "Se generează…" : "Scrieți întâi destinatarul"}
          >
            {busy ? "Se generează…" : "Generează schița"}
          </NMButton>
        </form>
      )}
    </section>
  );
}
