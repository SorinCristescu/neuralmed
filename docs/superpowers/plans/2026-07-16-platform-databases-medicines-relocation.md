# Platform Databases shell + Medicines relocation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Relocate the medicines operator admin from the tenant app into a new platform `/platform/databases` tab (superAdmin-gated), and rebuild practice `/medications` as a clinical browse list with a freshness signal.

**Architecture:** The medicines data + sync engine (tier1, global, non-PHI) are untouched — only surfaces move. The platform Databases page reuses the existing anomaly reads/components; practice `/medications` reuses the existing medicine search + RCP. Operator authorization moves from a `MEDICINES_ADMIN_CLERK_IDS` env allowlist to the platform `databases` capability (superAdmin).

**Tech Stack:** Next.js 16 (App Router, `(platform)`/`(practice)` route groups), Drizzle + postgres.js (tier1 via `db1`), Clerk, NM design system, vitest.

## Global Constraints

- Modified Next.js — read the relevant guide in `node_modules/next/dist/docs/` before writing App Router / server-action code.
- **Platform plane reads tier1 only** (`db1`); never imports `db2`/tier2. Medicines are tier1 non-PHI, so this holds trivially.
- User-facing copy is **Romanian**.
- Reuse existing pieces — the medicines engine, reads (`listSourceStatus`, `listOpenAnomalies`), search (`searchMedicines`/`queryMedicines`), RCP (`getCurrentRcp`), and components (`AnomalyRow`, `RcpPanel`) — do NOT reimplement them.
- Platform capability gate: `requirePlatformCap("databases")` (`src/lib/auth/platform-context.ts`); `platformCaps(ctx).databases` is superAdmin-only.
- Every task ends green: `npx tsc --noEmit`, `npm run lint` (at the pre-existing baseline), and `npm run test` for touched areas.
- Do NOT touch the medicines ingestion/sync/anomaly ENGINE, `pinMedicine`, or the practice formulary.

## File Structure

- **Create** `src/features/medicines/freshness.ts` — pure freshness summary from `SourceStatus[]` (testable, no I/O).
- **Create** `tests/unit/medicines-freshness.test.ts`.
- **Create** `src/app/(platform)/platform/databases/page.tsx` — tabbed Databases page (Medicamente live; Formulare/Lab placeholders).
- **Create** `src/components/features/medicines/MedicineBrowser.tsx` — client browse list (search + detail) for the practice app.
- **Modify** `src/features/medicines/server/actions.ts` — `resolveMedicinesAnomaly` gates on platform `databases` cap; revalidates `/platform/databases`.
- **Modify** `src/features/medicines/server/anomalies.ts` — remove `medicinesOperatorIds`/`isMedicinesOperator`.
- **Modify** `src/components/features/platform-nav/PlatformSidebarNav.tsx` — add the `Baze de date` nav item.
- **Modify** `src/app/(practice)/medications/page.tsx` — rebuild as the browse list + freshness line.
- **Modify** `.env.example` — remove `MEDICINES_ADMIN_CLERK_IDS`.

---

### Task 1: Freshness summary helper

**Files:**
- Create: `src/features/medicines/freshness.ts`
- Test: `tests/unit/medicines-freshness.test.ts`

**Interfaces:**
- Consumes: `SourceStatus` from `src/features/medicines/server/anomalies.ts` (`{ source, lastRunAt, lastOutcome, lastSuccessAt: Date | null, rowsIn }`).
- Produces: `summarizeMedicinesFreshness(status: SourceStatus[], now: Date): { lastSyncAt: Date | null; daysAgo: number | null; stale: boolean }`.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/medicines-freshness.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { summarizeMedicinesFreshness } from "@/features/medicines/freshness";
import type { SourceStatus } from "@/features/medicines/server/anomalies";

const S = (lastSuccessAt: Date | null): SourceStatus => ({
  source: "anmdmr",
  lastRunAt: lastSuccessAt,
  lastOutcome: lastSuccessAt ? "applied" : null,
  lastSuccessAt,
  rowsIn: 0,
});
const NOW = new Date("2026-07-16T12:00:00Z");

describe("summarizeMedicinesFreshness", () => {
  it("uses the most-recent successful sync across sources", () => {
    const r = summarizeMedicinesFreshness(
      [S(new Date("2026-07-13T12:00:00Z")), S(new Date("2026-06-01T12:00:00Z"))],
      NOW,
    );
    expect(r.daysAgo).toBe(3);
    expect(r.stale).toBe(false);
  });
  it("is stale past 14 days", () => {
    const r = summarizeMedicinesFreshness([S(new Date("2026-06-20T12:00:00Z"))], NOW);
    expect(r.stale).toBe(true);
  });
  it("never-synced is stale with null date", () => {
    const r = summarizeMedicinesFreshness([S(null), S(null)], NOW);
    expect(r).toEqual({ lastSyncAt: null, daysAgo: null, stale: true });
  });
});
```

- [ ] **Step 2: Run it — expect FAIL** (`npx vitest run tests/unit/medicines-freshness.test.ts`; module not found).

- [ ] **Step 3: Implement**

Create `src/features/medicines/freshness.ts`:

```ts
import type { SourceStatus } from "@/features/medicines/server/anomalies";

// Clinician-facing freshness signal (medicines brief §2.6 "stale is visible").
// The most-recent successful sync across sources is "how fresh the DB is";
// older than STALE_DAYS (or never synced) reads as possibly out of date.
const STALE_DAYS = 14;

export type MedicinesFreshness = {
  lastSyncAt: Date | null;
  daysAgo: number | null;
  stale: boolean;
};

export function summarizeMedicinesFreshness(
  status: SourceStatus[],
  now: Date,
): MedicinesFreshness {
  const times = status
    .map((s) => s.lastSuccessAt)
    .filter((d): d is Date => d != null)
    .map((d) => d.getTime());
  if (times.length === 0) return { lastSyncAt: null, daysAgo: null, stale: true };
  const lastMs = Math.max(...times);
  const daysAgo = Math.floor((now.getTime() - lastMs) / 86_400_000);
  return { lastSyncAt: new Date(lastMs), daysAgo, stale: daysAgo > STALE_DAYS };
}
```

- [ ] **Step 4: Run it — expect PASS.**

- [ ] **Step 5: Commit** — `feat(medicines): freshness summary helper`.

---

### Task 2: Re-gate `resolveMedicinesAnomaly` to platform superAdmin; retire the operator allowlist

**Files:**
- Modify: `src/features/medicines/server/actions.ts`
- Modify: `src/features/medicines/server/anomalies.ts` (remove `medicinesOperatorIds`, `isMedicinesOperator`)
- Modify: `.env.example` (remove `MEDICINES_ADMIN_CLERK_IDS`)
- Test: `tests/unit/resolve-anomaly-gate.test.ts`

**Interfaces:**
- Consumes: `getPlatformContext` (`src/lib/auth/platform-context.ts`), `platformCaps` (`src/lib/auth/platform-capabilities.ts`), existing `resolveAnomaly` (`src/features/medicines/server/anomalies.ts`), `resolveSchema` (already in actions.ts).

- [ ] **Step 1: Write the failing test** (rejects a non-superAdmin before any DB/Next call)

Create `tests/unit/resolve-anomaly-gate.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/platform-context", () => ({
  getPlatformContext: vi.fn(),
}));

import { getPlatformContext } from "@/lib/auth/platform-context";
import { resolveMedicinesAnomaly } from "@/features/medicines/server/actions";

const mockCtx = getPlatformContext as unknown as ReturnType<typeof vi.fn>;

describe("resolveMedicinesAnomaly gate", () => {
  beforeEach(() => mockCtx.mockReset());

  it("rejects a non-staff caller", async () => {
    mockCtx.mockResolvedValue(null);
    const r = await resolveMedicinesAnomaly({ anomalyId: crypto.randomUUID(), action: "reject" });
    expect(r.ok).toBe(false);
  });

  it("rejects a non-superAdmin platform staffer", async () => {
    mockCtx.mockResolvedValue({ clerkUserId: "u1", isSuperAdmin: false, platformRole: "sales" });
    const r = await resolveMedicinesAnomaly({ anomalyId: crypto.randomUUID(), action: "reject" });
    expect(r.ok).toBe(false);
  });
});
```

(Confirm `resolveSchema`'s exact field names in actions.ts — `anomalyId` / `action` — and match the test to them.)

- [ ] **Step 2: Run it — expect FAIL** (still imports `getPracticeContext`/`isMedicinesOperator`).

- [ ] **Step 3: Rework the action**

In `src/features/medicines/server/actions.ts`, replace the `getPracticeContext` + `isMedicinesOperator` import and gate. New body of `resolveMedicinesAnomaly`:

```ts
import { getPlatformContext } from "@/lib/auth/platform-context";
import { platformCaps } from "@/lib/auth/platform-capabilities";
// (drop the getPracticeContext + isMedicinesOperator imports if now unused by resolve;
//  pinMedicine still uses getPracticeContext — keep that import if so.)

export async function resolveMedicinesAnomaly(
  input: z.infer<typeof resolveSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const parsed = resolveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  try {
    const ctx = await getPlatformContext();
    if (!ctx || !platformCaps(ctx).databases) {
      return { ok: false, error: "Doar administratorul platformei poate rezolva anomalii." };
    }
    const result = await resolveAnomaly(ctx.clerkUserId, parsed.data);
    revalidatePath("/platform/databases");
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  } catch {
    return { ok: false, error: "Acțiunea a eșuat." };
  }
}
```

- [ ] **Step 4: Remove the allowlist helpers**

In `src/features/medicines/server/anomalies.ts`, delete `medicinesOperatorIds` and `isMedicinesOperator` (and update the file's header comment that references `MEDICINES_ADMIN_CLERK_IDS`). Remove the `MEDICINES_ADMIN_CLERK_IDS` line from `.env.example`. Grep to confirm no remaining references: `grep -rn "isMedicinesOperator\|MEDICINES_ADMIN_CLERK_IDS" src .env.example` → only gone.

- [ ] **Step 5: Run** `npx vitest run tests/unit/resolve-anomaly-gate.test.ts` (PASS) + `npx tsc --noEmit` (clean).

- [ ] **Step 6: Commit** — `refactor(medicines): resolve anomalies via platform superAdmin, drop operator allowlist`.

---

### Task 3: Platform Databases page (Medicamente tab) + nav

**Files:**
- Create: `src/app/(platform)/platform/databases/page.tsx`
- Modify: `src/components/features/platform-nav/PlatformSidebarNav.tsx` (add the `Baze de date` item)

**Interfaces:**
- Consumes: `requirePlatformCap` (`src/lib/auth/platform-context.ts`), `listSourceStatus` + `listOpenAnomalies` (`src/features/medicines/server/anomalies.ts`), `AnomalyRow` (`src/components/features/medicines/AnomalyQueue.tsx`, props `{ anomaly, canResolve }`), NM tabs (`NMTabs`, `NMTabsList`, `NMTabsTrigger`, `NMTabsContent` from `@/components/nm/tabs`).

- [ ] **Step 1: Add the nav item**

In `PlatformSidebarNav.tsx`, add to `PLATFORM_NAV` (after Users, before Settings), importing the `Database` lucide icon:

```ts
{ href: "/platform/databases", label: "Baze de date", icon: Database, show: (c) => c.databases },
```

- [ ] **Step 2: Build the page**

Create `src/app/(platform)/platform/databases/page.tsx` (server component). Gate, then reuse the medicines reads + `AnomalyRow` with `canResolve` always true (the surface is already superAdmin-gated). The status/anomaly rendering mirrors the OLD `(practice)/medications` page (source labels, outcome labels) — copy that presentation here.

```tsx
import { requirePlatformCap } from "@/lib/auth/platform-context";
import { listOpenAnomalies, listSourceStatus } from "@/features/medicines/server/anomalies";
import { AnomalyRow } from "@/components/features/medicines/AnomalyQueue";
import { NMTabs, NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";

export const metadata = { title: "Baze de date" };
export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = {
  anmdmr: "Nomenclator ANMDMR",
  canamed: "Prețuri CANAMED",
  cnas: "Subliste CNAS",
};

export default async function PlatformDatabasesPage() {
  await requirePlatformCap("databases");
  const [status, anomalies] = await Promise.all([listSourceStatus(), listOpenAnomalies()]);

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-4 p-8">
        <NMTabs defaultValue="medicamente">
          <NMTabsList>
            <NMTabsTrigger value="formulare">Formulare</NMTabsTrigger>
            <NMTabsTrigger value="lab">Lab</NMTabsTrigger>
            <NMTabsTrigger value="medicamente">Medicamente</NMTabsTrigger>
          </NMTabsList>

          <NMTabsContent value="formulare">
            <p className="p-8 text-center font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
              Formulare implicite — în curând.
            </p>
          </NMTabsContent>
          <NMTabsContent value="lab">
            <p className="p-8 text-center font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
              Catalog analize — în curând.
            </p>
          </NMTabsContent>

          <NMTabsContent value="medicamente" className="flex flex-col gap-8">
            <section className="grid gap-3">
              <h2 className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
                Surse
              </h2>
              <ul className="grid gap-2">
                {status.map((s) => (
                  <li key={s.source} className="flex flex-wrap items-baseline justify-between gap-2 border bg-card p-3">
                    <span className="text-sm font-medium">{SOURCE_LABEL[s.source] ?? s.source}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {s.lastSuccessAt
                        ? `sincronizat ${new Date(s.lastSuccessAt).toLocaleDateString("ro-RO")}`
                        : "nesincronizat"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="grid gap-3">
              <h2 className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
                Anomalii de sincronizare ({anomalies.length})
              </h2>
              {anomalies.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nicio anomalie deschisă.</p>
              ) : (
                <ul className="grid gap-3">
                  {anomalies.map((a) => (
                    <AnomalyRow key={a.id} anomaly={a} canResolve />
                  ))}
                </ul>
              )}
            </section>
          </NMTabsContent>
        </NMTabs>
      </div>
    </main>
  );
}
```

- [ ] **Step 3: Verify** — `npx tsc --noEmit` clean; confirm the ESLint tier2 boundary passes (no `db2`). Manual: superAdmin sees `/platform/databases` with the Medicamente tab + anomaly queue; a non-superAdmin staffer → `notFound()`.

- [ ] **Step 4: Commit** — `feat(platform): Databases page — Medicamente tab (relocated operator admin)`.

---

### Task 4: Practice `/medications` → clinical browse list + freshness line

**Files:**
- Create: `src/components/features/medicines/MedicineBrowser.tsx` (client)
- Modify: `src/app/(practice)/medications/page.tsx`

**Interfaces:**
- Consumes: `canClinical` + `getPracticeContext` (existing gate), `listSourceStatus` + `summarizeMedicinesFreshness` (Task 1), `searchMedicines` server action (`src/features/medicines/server/search.ts`, returns `{ ok, data: { hits: MedicineHit[], meta } }`), `MedicineHit` (`@/features/medicines/search-grouping`), `RcpPanel` (`src/components/features/medicines/RcpPanel.tsx`, props `{ cimCode, drug }`).

- [ ] **Step 1: Build the browser client component**

Create `src/components/features/medicines/MedicineBrowser.tsx` — a debounced search over `searchMedicines`, a hit list, and an expandable detail using `RcpPanel`. Mirror the debounce/sequence pattern already in `MedicineCombobox.tsx` (use a `.then()` chain, not async-in-effect, to satisfy the `react-hooks/set-state-in-effect` lint rule).

```tsx
"use client";

import * as React from "react";

import { searchMedicines } from "@/features/medicines/server/search";
import type { MedicineHit } from "@/features/medicines/search-grouping";
import { RcpPanel } from "@/components/features/medicines/RcpPanel";

export function MedicineBrowser() {
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<MedicineHit[]>([]);
  const [openCim, setOpenCim] = React.useState<string | null>(null);
  const seq = React.useRef(0);

  React.useEffect(() => {
    const mine = ++seq.current;
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => {
      void searchMedicines({ q }).then((result) => {
        if (mine !== seq.current) return; // stale response
        setHits(result.ok ? result.data.hits : []);
      });
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="flex flex-col gap-3">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Caută medicament sau substanță…"
        className="h-9 w-full max-w-md rounded-md border border-input bg-transparent px-3 text-sm"
      />
      <ul className="grid gap-2">
        {hits.map((h) => (
          <li key={h.cimCode} className="border bg-card p-3">
            <button
              type="button"
              className="flex w-full flex-col items-start text-left"
              onClick={() => setOpenCim(openCim === h.cimCode ? null : h.cimCode)}
            >
              <span className="text-sm font-medium">{h.commercialName}</span>
              <span className="text-xs text-muted-foreground">
                {[h.dci, h.pharmForm].filter(Boolean).join(" · ")}
              </span>
            </button>
            {openCim === h.cimCode && (
              <div className="mt-3">
                <RcpPanel cimCode={h.cimCode} drug={h.commercialName} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 2: Rebuild the page**

Replace `src/app/(practice)/medications/page.tsx` (keep the `canClinical` gate + admin notice). Add the freshness line, drop the anomaly queue / resolution entirely.

```tsx
import { canClinical } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { listSourceStatus } from "@/features/medicines/server/anomalies";
import { summarizeMedicinesFreshness } from "@/features/medicines/freshness";
import { MedicineBrowser } from "@/components/features/medicines/MedicineBrowser";

export const metadata = { title: "Medicație" };
export const dynamic = "force-dynamic";

export default async function MedicationsPage() {
  const ctx = await getPracticeContext();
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
```

- [ ] **Step 3: Verify** — `npx tsc --noEmit` clean; `npm run lint` at baseline. Manual: a physician opens `/medications`, sees the freshness line, searches "ramipril", expands a hit → RCP detail; NO anomaly queue / resolve controls; a practice admin sees the "no clinical access" notice.

- [ ] **Step 4: Commit** — `feat(medications): clinical browse list + freshness line (operator admin moved to platform)`.

---

## Self-Review

- **Spec coverage:** Databases page + Medicamente tab (T3) ✓; medicines relocation off practice (T3+T4) ✓; practice browse list + freshness (T1+T4) ✓; retire allowlist → platform gate (T2) ✓; Formulare/Lab placeholders (T3) ✓; engine/pinMedicine untouched ✓.
- **Type consistency:** `SourceStatus.lastSuccessAt: Date | null` used by both T1 and T3; `MedicineHit` fields (`cimCode`, `commercialName`, `dci`, `pharmForm`) match `search-grouping.ts`; `RcpPanel` props `{ cimCode, drug }`; `AnomalyRow` props `{ anomaly, canResolve }`; `platformCaps(ctx).databases` boolean.
- **Placeholder scan:** the only "în curând" strings are intended UI copy for the deferred tabs.
- **Open confirm:** in T2, verify `resolveSchema`'s field names in `actions.ts` and align the test; confirm `pinMedicine` still needs its `getPracticeContext` import before removing it.
