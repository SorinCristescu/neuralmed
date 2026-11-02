"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { REPORT_REASONS, type ReportReason } from "@/features/telemedicine/reports";
import { reportMyTeleconsultNotHeld } from "@/features/telemedicine/server/call-actions";

// «Nu s-a ținut» in the portal (#256, Q-B9): within 24 h of a Teleconsultație
// marked held, the patient says it did not really happen. The cabinet
// answers, the Platform decides.
export function ReportNotHeld({ appointmentId }: { appointmentId: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<ReportReason | null>(null);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="justify-self-start text-sm text-muted-foreground underline underline-offset-4" data-doc="nu-s-a-tinut">
        Nu s-a ținut?
      </button>
    );
  }

  async function send() {
    if (!reason) return setError("Alegeți motivul.");
    setBusy(true);
    setError(null);
    const r = await reportMyTeleconsultNotHeld(appointmentId, reason, note);
    setBusy(false);
    if (r.ok) router.refresh();
    else setError(r.message);
  }

  return (
    <div className="grid gap-3 rounded-[var(--r-ctl)] border border-border-muted p-3" data-doc="semnalare-nu-s-a-tinut">
      <p className="text-sm font-medium">Ce s-a întâmplat?</p>
      <div className="grid gap-2" role="radiogroup" aria-label="Motivul">
        {(Object.keys(REPORT_REASONS) as ReportReason[]).map((key) => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input type="radio" name="motiv" checked={reason === key} onChange={() => setReason(key)} />
            {REPORT_REASONS[key]}
          </label>
        ))}
      </div>
      <label className="grid gap-1 text-sm">
        <span className="text-muted-foreground">Detalii (opțional, fără informații medicale)</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="rounded-[var(--r-ctl)] border border-border p-2 text-sm" />
      </label>
      {error && <p role="alert" className="text-sm text-danger-strong">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <NMButton type="button" size="sm" disabled={busy} onClick={() => void send()}>
          Trimite semnalarea
        </NMButton>
        <NMButton type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
          Renunță
        </NMButton>
      </div>
      <p className="text-xs text-muted-foreground">Cabinetul își spune versiunea, apoi echipa NeuralMed decide.</p>
    </div>
  );
}
