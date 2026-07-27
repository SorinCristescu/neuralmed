"use client";

import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { NMButton } from "@/components/nm/button";
import type { CabinetTelephonyRow } from "@/features/platform/server/clients";
import {
  provisionNumber,
  setAiReceptionEnabled,
  setForwardingVerified,
} from "@/features/platform/server/receptionNumberActions";
import { notify } from "@/lib/toast";

// Platform → Clienți → client. The three ops steps of brief §9, in the order
// they must happen: provision a dedicated number, verify the cabinet's
// forwarding actually lands on it, then switch reception on. The enable
// action refuses out of order, so this UI mirrors that rather than
// re-implementing the rule.

export function ReceptionActivationToggle({
  practiceId,
  telephony,
}: {
  practiceId: string;
  telephony: CabinetTelephonyRow | null;
}) {
  const [number, setNumber] = React.useState(telephony?.twilioNumber ?? null);
  const [verified, setVerified] = React.useState(telephony?.forwardingVerified ?? false);
  const [enabled, setEnabled] = React.useState(telephony?.aiReceptionEnabled ?? false);
  const [pending, setPending] = React.useState<string | null>(null);

  async function run(key: string, fn: () => Promise<void>) {
    if (pending) return;
    setPending(key);
    try {
      await fn();
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-[0.7rem] uppercase tracking-[0.04em] text-muted-foreground">
          Recepție AI
        </span>
        <span className="text-sm tabular-nums">{number ?? "fără număr"}</span>
        <Badge variant={enabled ? "default" : "secondary"}>
          {enabled ? "Activă" : "Inactivă"}
        </Badge>
        <Badge variant={verified ? "default" : "secondary"}>
          {verified ? "Redirecționare OK" : "Redirecționare neverificată"}
        </Badge>
        <span className="font-mono text-[0.7rem] text-muted-foreground">
          linie cabinet: {telephony?.realPhone ?? "—"}
          {telephony?.carrier ? ` (${telephony.carrier})` : ""}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <NMButton
          type="button"
          size="sm"
          variant="primary"
          disabled={!!pending || !!number}
          onClick={() =>
            run("provision", async () => {
              const r = await provisionNumber({ practiceId });
              if (!r.ok) {
                notify.error(r.message);
                return;
              }
              setNumber(r.phoneNumber);
              notify.success(`Număr alocat: ${r.phoneNumber}`);
            })
          }
        >
          {pending === "provision" ? "Se alocă…" : "1. Alocă număr Twilio"}
        </NMButton>

        <NMButton
          type="button"
          size="sm"
          variant="ghost"
          disabled={!!pending || !number}
          onClick={() =>
            run("verify", async () => {
              const next = !verified;
              const r = await setForwardingVerified({ practiceId, verified: next });
              if (!r.ok) {
                notify.error(r.message);
                return;
              }
              setVerified(next);
              notify.success(
                next
                  ? "Redirecționare marcată ca verificată."
                  : "Verificarea redirecționării a fost retrasă.",
              );
            })
          }
        >
          {pending === "verify"
            ? "Se salvează…"
            : verified
              ? "2. Retrage verificarea"
              : "2. Marchează redirecționarea verificată"}
        </NMButton>

        <NMButton
          type="button"
          size="sm"
          variant={enabled ? "ghost" : "primary"}
          disabled={!!pending}
          onClick={() =>
            run("enable", async () => {
              const next = !enabled;
              const r = await setAiReceptionEnabled({ practiceId, enabled: next });
              if (!r.ok) {
                notify.error(r.message);
                return;
              }
              setEnabled(next);
              notify.success(next ? "Recepția AI este activă." : "Recepția AI a fost oprită.");
            })
          }
        >
          {pending === "enable"
            ? "Se salvează…"
            : enabled
              ? "3. Oprește recepția AI"
              : "3. Pornește recepția AI"}
        </NMButton>
      </div>
    </div>
  );
}
