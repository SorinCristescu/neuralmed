"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { NMConfirmDialog } from "@/components/nm/confirm-dialog";
import { setDefaultTemplateAppliesToAll } from "@/features/platform/server/formTemplateActions";
import { notify } from "@/lib/toast";

// Platformă → Șabloane → a template: «Activ în toate cabinetele». On, every
// cabinet without its own copy gets this template published at once, every
// new cabinet gets it, and each new platform version reaches the copies the
// cabinets have not changed (rollout.ts).

export function AppliesToAllToggle({
  id,
  appliesToAll,
  published,
}: {
  id: string;
  appliesToAll: boolean;
  published: boolean;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  async function change(next: boolean) {
    setPending(true);
    try {
      const result = await setDefaultTemplateAppliesToAll({ id, appliesToAll: next });
      if (!result.ok) return void notify.error(result.message);
      const r = result.report;
      notify.success(
        next
          ? `Activ în toate cabinetele: ${r?.created ?? 0} copii noi, ${r?.updated ?? 0} actualizate, ${r?.kept ?? 0} păstrate.`
          : "Nu se mai publică automat în cabinete. Copiile existente rămân.",
      );
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border border-border-muted bg-card p-4">
      <div className="grid gap-1">
        <p className="font-mono text-xs font-medium uppercase tracking-[0.04em]">
          Toate cabinetele · {appliesToAll ? "activ" : "inactiv"}
        </p>
        <p className="text-sm text-muted-foreground">
          {appliesToAll
            ? "Fiecare cabinet are acest formular publicat. Versiunile noi ajung la cabinetele care nu și-au modificat copia."
            : "Cabinetele îl pot prelua din Formulare → Din șablon. Activat, apare publicat în toate cabinetele."}
        </p>
      </div>
      <NMButton
        size="sm"
        variant={appliesToAll ? "ghost" : "primary"}
        disabled={pending || (!published && !appliesToAll)}
        onClick={() => (appliesToAll ? void change(false) : setConfirm(true))}
      >
        {pending ? "Se aplică…" : appliesToAll ? "Oprește" : "Activează în toate cabinetele"}
      </NMButton>
      <NMConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Activați în toate cabinetele?"
        description={
          <p>
            Formularul se publică acum în fiecare cabinet care nu are propria variantă, și în fiecare cabinet nou.
            Cabinetele care și-au modificat copia nu sunt atinse.
          </p>
        }
        confirmLabel="Activează"
        pendingLabel="Se aplică…"
        onConfirm={() => change(true)}
      />
    </div>
  );
}
