import { redirect } from "next/navigation";

import { canClinical, canOpen, homeFor } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { listSourceStatus } from "@/features/medicines/server/anomalies";
import { summarizeMedicinesFreshness } from "@/features/medicines/freshness";
import { MedicineBrowser } from "@/components/features/medicines/MedicineBrowser";

// Medicines browse (M2a databases relocation, Task 4): a clinical search +
// detail list over the nomenclator, with a lightweight freshness line. The
// sync-status / anomaly-queue operator admin that used to live here has moved
// to /platform/databases (Task 3) — this page never offers resolution.

export const metadata = { title: "Medicație" };
export const dynamic = "force-dynamic";

export default async function MedicationsPage() {
  const ctx = await getPracticeContext();
  if (canClinical(ctx) && !canOpen(ctx, "medications")) redirect(homeFor(ctx));
  if (!canClinical(ctx)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Rolul de administrator nu are acces la datele clinice.
        </p>
      </main>
    );
  }

  const status = await listSourceStatus();
  const fresh = summarizeMedicinesFreshness(status, new Date());

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-4 p-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
            Medicație — nomenclator
          </h1>
          <span
            className={`font-mono text-xs ${fresh.stale ? "text-amber-600" : "text-muted-foreground"}`}
          >
            {fresh.lastSyncAt
              ? `sincronizat acum ${fresh.daysAgo} zile${fresh.stale ? " · date posibil neactualizate" : ""}`
              : "date posibil neactualizate"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Date publice de referință (ANMDMR/CANAMED/CNAS). Platforma nu verifică interacțiuni.
        </p>
        <MedicineBrowser />
      </div>
    </main>
  );
}
