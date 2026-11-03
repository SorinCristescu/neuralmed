"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { OUTCOME_LABEL, type DoctorOutcome } from "@/features/telemedicine/outcome";
import { closeTeleconsultation, getCloseJournal, moveTeleconsultation } from "@/features/telemedicine/server/call-actions";
import { notify } from "@/lib/toast";
import { useCallAudioInUse } from "@/lib/capture/call-audio";

// Closing a Teleconsultație (#256, T7; the design's «Închiderea apelului»):
// the journal the Fișa will receive (HG 1133 art. 10) and the way it ended.
// «Încheiată normal» is the usual one; «Transformă», «Mută» and «Neefectuată»
// are the special cases; «Pacientul nu a venit» opens 10 minutes after the
// start, if nobody was let in (Q-B10).

export type Closed = { outcome: DoctorOutcome | "moved"; href?: string };

type Preview = { lines: { label: string; value: string }[]; canMarkPatientAbsent: boolean };

export function CloseSheet({
  appointmentId,
  onBack,
  beforeClose,
  onClosed,
}: {
  appointmentId: string;
  onBack: () => void;
  /** Ends the room for everyone, right before the outcome is written. */
  beforeClose: () => void;
  onClosed: (c: Closed) => void;
}) {
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [converting, setConverting] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const scribeOn = useCallAudioInUse();

  React.useEffect(() => {
    let live = true;
    void getCloseJournal(appointmentId).then((r) => {
      if (!live) return;
      if (r.ok) setPreview({ lines: r.lines, canMarkPatientAbsent: r.canMarkPatientAbsent });
      else notify.error(r.message);
    });
    return () => {
      live = false;
    };
  }, [appointmentId]);

  async function close(outcome: DoctorOutcome) {
    setBusy(true);
    beforeClose();
    const r = await closeTeleconsultation(appointmentId, outcome, outcome === "converted" ? reason : undefined);
    setBusy(false);
    if (r.ok) onClosed({ outcome });
    else notify.error(r.message);
  }

  async function move() {
    setBusy(true);
    beforeClose();
    const r = await moveTeleconsultation(appointmentId);
    setBusy(false);
    if (r.ok) onClosed({ outcome: "moved", href: r.href });
    else notify.error(r.message);
  }

  return (
    <div className="grid gap-3 overflow-y-auto p-3 text-white" data-doc="inchidere-teleconsultatie">
      <div className="grid gap-1">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-[#9E9E9E]">Închideți teleconsultația</p>
        <p className="text-xs text-[#C9CBD1]">Se scrie automat în Fișă (HG 1133, art. 10):</p>
      </div>
      {scribeOn && (
        <p role="alert" className="border border-warning bg-warning-soft p-2 text-xs text-foreground">
          Scribe-ul încă înregistrează. Apăsați întâi «Încheie consultația» în Fișă, ca nota să primească tot apelul.
        </p>
      )}
      {preview ? (
        <dl className="grid gap-1.5 border border-white/20 p-3 text-xs" data-doc="jurnal-previzualizare">
          {preview.lines.map((l) => (
            <div key={l.label} className="grid grid-cols-[6.5rem_1fr] gap-2">
              <dt className="font-mono uppercase tracking-[0.04em] text-[#9E9E9E]">{l.label}</dt>
              <dd>{l.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="font-mono text-xs text-[#9E9E9E]">Se pregătește jurnalul…</p>
      )}
      <NMButton type="button" disabled={busy || !preview} onClick={() => void close("completed")}>
        {OUTCOME_LABEL.completed}
      </NMButton>
      {converting ? (
        <div className="grid gap-2 border border-white/20 p-3">
          <label className="grid gap-1 text-xs">
            <span className="text-[#C9CBD1]">Motivul, pentru jurnal (opțional)</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              placeholder="De exemplu: necesită examinare fizică"
              className="h-9 border border-white/30 bg-transparent px-2 text-sm text-white placeholder:text-[#7D818B]"
            />
          </label>
          <NMButton type="button" size="sm" disabled={busy} onClick={() => void close("converted")}>
            Transformă și programează la cabinet
          </NMButton>
        </div>
      ) : (
        <NMButton type="button" variant="ghost" size="sm" disabled={busy || !preview} onClick={() => setConverting(true)}>
          Transformă în consultație la cabinet
        </NMButton>
      )}
      <NMButton type="button" variant="ghost" size="sm" disabled={busy || !preview} onClick={() => void move()}>
        Mută teleconsultația
      </NMButton>
      <NMButton type="button" variant="ghost" size="sm" disabled={busy || !preview} onClick={() => void close("technical")}>
        {OUTCOME_LABEL.technical}
      </NMButton>
      {preview?.canMarkPatientAbsent && (
        <NMButton type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void close("patient_absent")}>
          {OUTCOME_LABEL.patient_absent}
        </NMButton>
      )}
      <button type="button" onClick={onBack} disabled={busy} className="justify-self-start text-xs text-[#C9CBD1] underline-offset-4 hover:underline">
        Înapoi
      </button>
    </div>
  );
}

/** Where the doctor goes after closing, and what they are told. */
export function afterClose(c: Closed): { message: string; href: string | null } {
  switch (c.outcome) {
    case "converted":
      return { message: "Teleconsultația s-a încheiat. Programați pacientul la cabinet din «Programare nouă».", href: "/appointments" };
    case "moved":
      return { message: "Alegeți ora nouă cu «Mută». Pacientul primește emailul cu ora nouă.", href: c.href ?? "/appointments" };
    case "technical":
      return { message: "Teleconsultația a fost marcată neefectuată.", href: null };
    case "patient_absent":
      return { message: "Teleconsultația a fost marcată: pacientul nu a venit.", href: null };
    default:
      return { message: "Teleconsultația s-a încheiat. Jurnalul e în Fișă.", href: null };
  }
}
