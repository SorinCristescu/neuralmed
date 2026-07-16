# Platform Databases shell + Medicines relocation — design

**Date:** 2026-07-16
**Status:** Approved (design) — pending implementation plan
**Scope:** Milestone 2a of the Platform HQ control-plane. First slice of the "Databases" milestone. Deferred to their own later cycles: platform default form templates (the `Formulare` tab) and the lab-catalogue subsystem (the `Lab` tab).

## Problem

The medicines reference-data **operator admin** (per-source sync status + the anomaly queue + anomaly resolution) lives in the tenant app at `(practice)/medications`, gated by a `MEDICINES_ADMIN_CLERK_IDS` env allowlist. But medicines are **global** reference data with a **global** anomaly queue (one resolution affects every practice) — this is platform-operator work, not tenant work. It sits in the wrong plane, and it means the practice `/medications` route shows operations chrome instead of what a clinician actually wants there: the medicine list.

The Platform HQ plane (Foundation + M1, now on `main`) has a `databases` capability and a nav slot, but no page behind it.

## Goals

1. Stand up the platform **Databases** page (`/platform/databases`) as a tabbed surface — `Formulare` · `Lab` · `Medicamente` — superAdmin-gated. Only **Medicamente** is functional in this slice; the other two are placeholders for their own cycles.
2. **Relocate** the medicines operator admin (sync status + anomaly queue + resolution) from the practice app into the Medicamente tab, reusing the existing reads and components unchanged.
3. Rebuild practice `/medications` as a **clinical browse list** of the nomenclature (search + medicine detail), keeping a lightweight **freshness** indicator so the "stale data is visible" safety signal is preserved for clinicians.
4. Retire the `MEDICINES_ADMIN_CLERK_IDS` allowlist: operator actions gate on the platform `databases` capability (superAdmin) instead.

## Non-goals

- **No change to the medicines ingestion / sync / anomaly ENGINE** — `src/features/medicines/sync/*`, the source tables, and the sync-run/anomaly model are untouched. This is surface relocation + one new browse list.
- No `Formulare` (default form templates) or `Lab` (lab-catalogue) implementation — placeholders only.
- No change to `pinMedicine` / the practice formulary (a practice-scoped concern that legitimately stays in the tenant app).
- No new medicines data, no new sources.

## Design

### Plane split (data unchanged; only surfaces move)

| Surface | Today | After |
|---|---|---|
| Sync status + anomaly queue + resolution | `(practice)/medications` page, gated by `MEDICINES_ADMIN_CLERK_IDS` | `/platform/databases` → Medicamente tab, gated by `platformCaps.databases` (superAdmin) |
| Practice `/medications` | the operator admin | a browse list (search + detail) + a "last synced" freshness line |
| `resolveMedicinesAnomaly` action | `getPracticeContext` + `isMedicinesOperator` | `getPlatformContext` + `databases` cap |
| `isMedicinesOperator` / `MEDICINES_ADMIN_CLERK_IDS` | operator gate | removed |

### 1. Platform Databases page — `src/app/(platform)/platform/databases/page.tsx`

- Gated at the top with `requirePlatformCap("databases")` (the M1 guard; superAdmin only for now).
- A tabbed layout (`Formulare` · `Lab` · `Medicamente`) using the existing NM tabs primitives (`src/components/nm/tabs`). Default tab: Medicamente.
- **Medicamente tab** reuses, unchanged: the reads `listSourceStatus()` + `listOpenAnomalies()` (`src/features/medicines/server/anomalies.ts`) and the `AnomalyQueue`/`AnomalyRow` component (`src/components/features/medicines/AnomalyQueue.tsx`), rendered with `canResolve` always true (the whole surface is already superAdmin-gated). Shows the full per-source status detail (source label, last-success date, last outcome) + the open anomaly queue with resolution controls.
- **Formulare / Lab tabs**: "în curând" placeholders.
- Nav: the `Baze de date` item is already declared for the `databases` cap in `PlatformSidebarNav`; wire its `href` to `/platform/databases`.

### 2. Practice `/medications` → clinical browse list

Rebuild `src/app/(practice)/medications/page.tsx` (stays `canClinical`-gated; admins still see the "no access" notice):

- **Freshness line** (top): a compact "sincronizat acum N zile" summary derived from `listSourceStatus()` — the most-recent successful sync across sources, or a "date posibil neactualizate" warning when stale. Read-only; no anomaly queue, no resolution. Preserves the stale-visibility property (medicines brief §2.6).
- **Search + list**: a search box over the existing `queryMedicines(...)` / `searchMedicines(...)` (`src/features/medicines/server/search.ts`) — the same search that powers the prescribing combobox — rendering a results list (name, form, prescription/reimbursement flags).
- **Medicine detail**: selecting a medicine shows details via `resolveMedicineAt(...)` / `lookupMedicine(...)` (`src/features/medicines/server/resolve.ts`) for price/reimbursement and `getCurrentRcp(...)` / `queryCurrentRcp(...)` (`src/features/medicines/server/rcp.ts`) for the SmPC (reuse `RcpPanel.tsx`). Detail view is read-only browsing; no interaction checks (the existing disclaimer copy carries over).

### 3. Gating change — `src/features/medicines/server/actions.ts`

- `resolveMedicinesAnomaly`: replace `getPracticeContext()` + `isMedicinesOperator(ctx.clerkUserId)` with `getPlatformContext()` + `platformCaps(ctx).databases` (superAdmin). On reject, return the same `{ ok:false, error }` shape (RO message). `resolveAnomaly(...)` still takes the actor's clerk id — now `ctx.clerkUserId` from the platform context. Revalidate `/platform/databases` instead of `/medications`.
- Remove `isMedicinesOperator` / `medicinesOperatorIds` from `src/features/medicines/server/anomalies.ts` and the `MEDICINES_ADMIN_CLERK_IDS` reference in `.env.example`. (Only the relocated page and this action used them.)
- `pinMedicine` unchanged.

### RLS / boundary note

Everything here is **tier1** (medicines reference data is non-PHI). The platform Databases page reads tier1 via `db1`, consistent with the M1 invariant (platform never touches tier2). No RLS work.

## Testing

- **Unit:**
  - The freshness helper (most-recent-sync → "acum N zile" / stale warning) across: fresh, N-days-old, never-synced, and mixed-source inputs.
  - `resolveMedicinesAnomaly` gate: superAdmin passes; a non-superAdmin platform staffer and a practice member are rejected with the RO error (mock `getPlatformContext`).
- **Unaffected:** the medicines sync/engine/anomaly isolation tests (data layer unchanged) must stay green.
- **Manual smoke:** superAdmin opens `/platform/databases` → Medicamente, resolves an open anomaly; a physician opens `/medications`, sees the freshness line + can search/browse a medicine's detail, and has no resolve controls; a practice admin still sees the "no clinical access" notice.

## Rollout

1. Build the platform Databases page (Medicamente tab live; Formulare/Lab placeholders); wire the nav href.
2. Rework `resolveMedicinesAnomaly` to the platform gate; remove the medicines-operator allowlist.
3. Rebuild practice `/medications` as the browse list + freshness line.
4. superAdmin verifies resolution on the platform; a clinician verifies browse + freshness in the practice app.

## Open questions

None blocking. The `databases` capability is superAdmin-only today; if NeuralMed later wants non-founder medicines operators, add a `databases`-capable platform role — out of scope here.
