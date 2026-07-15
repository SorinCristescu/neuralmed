"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import { resolveMedicinesAnomaly } from "@/features/medicines/server/actions";
import type { OpenAnomaly } from "@/features/medicines/server/anomalies";
import { Button } from "@/components/ui/button";

// Anomaly resolve actions (brief §5.3): apply / reject, operator-only.
// The payload is rendered raw (pretty JSON) — this is an operator surface;
// the observed data IS the decision input, don't summarise it away.

const KIND_LABEL: Record<string, string> = {
  schema_drift: "Schimbare de format la sursă (schema drift)",
  parse_error: "Eroare de parsare / validare",
  price_jump: "Variație de preț peste toleranță",
  mass_change: "Schimbare în masă (posibilă eroare de format)",
  row_count_drop: "Scădere bruscă a numărului de rânduri",
  withdrawn_active_medicine: "Medicament retras, prescris recent",
  status_change: "Autorizație suspendată / retrasă",
  discovery_empty: "Nicio listă descoperită pe pagina CNAS",
  staleness: "Sursă neactualizată peste prag",
  rcp_slice_degraded: "Extracția RCP §4.5 eșuează frecvent",
};

export function AnomalyRow({
  anomaly,
  canResolve,
}: {
  anomaly: OpenAnomaly;
  canResolve: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const resolve = (decision: "apply" | "reject") =>
    startTransition(async () => {
      const result = await resolveMedicinesAnomaly({
        anomalyId: anomaly.id,
        decision,
      });
      if (!result.ok) toast.error(result.error ?? "Acțiunea a eșuat.");
      else toast.success(decision === "apply" ? "Snapshot aplicat." : "Anomalie respinsă.");
    });

  const hasSnapshot = Boolean(
    (anomaly.payload as { snapshotId?: string }).snapshotId,
  );

  return (
    <li className="grid gap-2 border-l-2 border-warning bg-warning/10 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium">
          {KIND_LABEL[anomaly.kind] ?? anomaly.kind}
        </p>
        <time className="shrink-0 font-mono text-xs text-muted-foreground">
          {new Date(anomaly.createdAt).toLocaleString("ro-RO")}
        </time>
      </div>
      <pre className="max-h-48 overflow-auto rounded bg-muted/50 p-2 font-mono text-xs">
        {JSON.stringify(anomaly.payload, null, 2)}
      </pre>
      {canResolve ? (
        <div className="flex gap-2">
          {hasSnapshot ? (
            <Button
              size="sm"
              disabled={pending}
              onClick={() => resolve("apply")}
            >
              Aplică snapshotul
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => resolve("reject")}
          >
            Respinge
          </Button>
        </div>
      ) : null}
    </li>
  );
}
