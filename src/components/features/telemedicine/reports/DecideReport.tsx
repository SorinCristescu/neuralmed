"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import type { ReportDecision } from "@/features/telemedicine/reports";
import { decideTeleconsultReport } from "@/features/telemedicine/server/platformActions";
import { notify } from "@/lib/toast";

/** The Platform's decision on a «Nu s-a ținut» (#256, Q-E2): once, with an optional note the patient sees. */
export function DecideReport({ appointmentId, canDecide }: { appointmentId: string; canDecide: boolean }) {
  const router = useRouter();
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  if (!canDecide) return <p className="font-mono text-xs text-muted-foreground">Decide un superAdmin.</p>;
  async function decide(decision: ReportDecision) {
    setBusy(true);
    const r = await decideTeleconsultReport({ appointmentId, decision, note: note.trim() || undefined });
    setBusy(false);
    if (r.ok) {
      notify.success("Decizia a fost înregistrată. Pacientul o vede în portal.");
      router.refresh();
    } else notify.error(r.message);
  }
  return (
    <div className="grid gap-2" data-doc="decizie-semnalare">
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        placeholder="Notă pentru pacient (opțional)"
        className="h-9 border border-border px-2 text-sm"
      />
      <div className="flex flex-wrap gap-2">
        <NMButton type="button" size="sm" disabled={busy} onClick={() => void decide("not_held")}>
          Nu s-a ținut
        </NMButton>
        <NMButton type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void decide("held")}>
          S-a ținut
        </NMButton>
      </div>
    </div>
  );
}
