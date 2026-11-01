import Link from "next/link";
import { redirect } from "next/navigation";

import { canClinical, canOpen, homeFor, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { listSourceStatus } from "@/features/medicines/server/anomalies";
import { summarizeMedicinesFreshness } from "@/features/medicines/freshness";
import { MedicineBrowser } from "@/components/features/medicines/MedicineBrowser";
import { getMedicationTargetForContext } from "@/features/scribe/server/medication-target";

// Medicines browse (M2a databases relocation, Task 4): a clinical search +
// detail list over the nomenclator, with a lightweight freshness line. The
// sync-status / anomaly-queue operator admin that used to live here has moved
// to /platform/databases (Task 3) — this page never offers resolution.

export const metadata = { title: "Medicație" };
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MedicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ visit?: string }>;
}) {
  const [ctx, { visit }] = await Promise.all([getPracticeContext(), searchParams]);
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

  // ?visit= (7.13, #179): opened from a consultation, each medicine can be
  // added to it. Only the physician's own visit, while it still takes one.
  const target =
    visit && UUID_RE.test(visit) && isPhysician(ctx) ? await getMedicationTargetForContext(ctx, visit) : null;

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
        {target && (
          <div className="flex flex-wrap items-baseline justify-between gap-2 border border-primary/40 bg-primary/5 px-4 py-3">
            <p className="text-sm">
              Adăugați medicamente în consultația pacientului <span className="font-medium">{target.patientName}</span>
              {target.mode === "capture" ? ", în timpul înregistrării." : ", la revizuirea schiței."}
            </p>
            <Link
              href={`/visits/${target.visitId}`}
              className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground underline-offset-4 hover:underline"
            >
              ← Înapoi la consultație
            </Link>
          </div>
        )}
        <MedicineBrowser
          target={target ? { visitId: target.visitId, patientName: target.patientName } : undefined}
        />
      </div>
    </main>
  );
}
