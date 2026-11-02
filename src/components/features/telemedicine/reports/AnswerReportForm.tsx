"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { answerTeleconsultReport } from "@/features/telemedicine/server/call-actions";
import { notify } from "@/lib/toast";

/** The cabinet's version of a «Nu s-a ținut» (#256): it may be corrected until the Platform decides. */
export function AnswerReportForm({ appointmentId, initial }: { appointmentId: string; initial: string | null }) {
  const router = useRouter();
  const [text, setText] = React.useState(initial ?? "");
  const [busy, setBusy] = React.useState(false);
  async function send() {
    setBusy(true);
    const r = await answerTeleconsultReport(appointmentId, text);
    setBusy(false);
    if (r.ok) {
      notify.success("Versiunea cabinetului a fost trimisă echipei NeuralMed.");
      router.refresh();
    } else notify.error(r.message);
  }
  return (
    <div className="grid gap-2" data-doc="versiunea-cabinetului">
      <label className="grid gap-1 text-sm">
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Versiunea cabinetului</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          rows={4}
          placeholder="Ce s-a întâmplat, din partea cabinetului. Fără informații medicale."
          className="border border-border p-2 text-sm"
        />
      </label>
      <NMButton type="button" size="sm" className="justify-self-start" disabled={busy || !text.trim()} onClick={() => void send()}>
        {initial ? "Actualizează versiunea" : "Trimite versiunea"}
      </NMButton>
    </div>
  );
}
