# Component reuse map

> **Constraint:** styling is entirely out of scope. No `.css` file was read for content, no Tailwind class analysed, no visual change proposed, no design-system restructuring considered. This document addresses **structure, props, composition and data flow only.**
>
> **Scope decision:** method plus ranked candidates with evidence, and a run plan for the exhaustive census. The full pass runs after approval.

---

## 1. Method

**Surface definition.** Four surfaces, as Next.js route groups:

| Surface | Route group |
|---|---|
| **P** platform admin | `src/app/(platform)/platform/` |
| **C** cabinet | `src/app/(practice)/` |
| **T** patient portal | `src/app/(patient)/portal/` |
| **U** public | `src/app/(public)/` — includes `intake/[token]`, the patient pre-visit form |

**Usage map** = transitive static import closure from every file in each route group, plus `src/app/layout.tsx`, plus `next/dynamic` call sites. A component reachable only through a string-keyed dynamic registry would be missed — none was found.

**Duplication test.** Two components are near-duplicates when their *state shape and control flow* match and only the data source and leaf renderers differ. Visual similarity is not evidence and was not used.

**Blast radius** = number of import sites that must change × whether the change crosses a trust boundary (physician-authenticated ↔ unauthenticated token) × whether a server action signature moves.

---

## 2. Inventory and the headline number

| Group | Files | Nature |
|---|---|---|
| `src/components/ui/` | 21 | shadcn/base-ui primitives |
| `src/components/nm/` | 11 | "NeuralMed" primitives — a **parallel** primitive set |
| `src/components/brand/`, `src/components/*.tsx` | 3 | logo, theme provider/script |
| `src/components/features/**` | ~99 across 26 dirs | feature components |
| `src/features/assistant/components/` | 8 | the **only** feature owning co-located components |

**The headline: of ~99 feature components, six are used on more than one surface, and all six are chrome.**

Those six — `nav/Clock`, `nav/NotificationBell`, `nav/Topbar`, `nav/breadcrumb-tabs`, `org/org-switcher`, `user/user-card` — are shared between platform and cabinet, and they work only because both shells provide the same context contract despite having different sidebars (`nav/Sidebar` vs `platform-nav/PlatformSidebar`). **That is the working pattern for cross-surface reuse in this codebase, and it is worth naming: shared components depend on a context contract, not on a shared shell.**

> **Corrected 30 July 2026 — the contract is THREE providers, not two, and the audit's original count was wrong.** It is `SidebarContext` (`src/components/ui/sidebar.tsx:44`), `BreadcrumbTrailContext` (`src/components/features/nav/breadcrumb-tabs.tsx:19`) **and `TooltipProvider`** (`src/components/ui/tooltip.tsx`).
>
> This surfaced as a live crash, not as analysis: `(platform)/layout.tsx` provided the first two but not the third, so `Topbar → NotificationBell` threw *"`Tooltip` must be used within `TooltipProvider`"* and took down the entire platform surface. `(practice)/layout.tsx:62` had it all along — with a comment explaining that Radix needs an ancestor provider per tooltip.
>
> **The finding this proves is the one above, sharpened:** an implicit context contract is invisible. Nothing in `NotificationBell`'s type signature says it requires three providers, so a second shell can satisfy two of three, typecheck cleanly, and crash at render. That is the same class of defect as the invisible tenancy coupling in §3 — a requirement that exists only at runtime. Fixed by adding the provider to the platform shell; the durable fix is making the contract explicit, which belongs with the reuse work below.

Nothing domain-level is shared across surfaces **except the form renderer**, which is the subject of §4.

Two structural observations recorded without recommendation:
- **Two contradictory conventions for the same thing.** 25 domains put UI in `src/components/features/<domain>/`; `assistant` puts it in `src/features/assistant/components/`. The assistant components are indistinguishable in kind from `components/features/scribe/`. Pick one; either is fine.
- **The patient portal imports one feature component and four primitives.** `portability/PortabilityCard`, plus `nm/button`, `nm/input`, `ui/skeleton`, `ui/sonner`. That is not under-reuse — it is a surface that currently does almost nothing (see `audit-findings.md` §2 row 15).

---

## 3. Coupling that blocks reuse — the invisible one first

**Sixty of ~99 feature components import a server action directly.** They are not presentational; each is welded to one backend entry point.

The dangerous coupling is the one that does not appear in any type signature:

> **No cabinet component takes a `practiceId`.** Tenancy is resolved inside the action, from the Clerk session — `src/features/forms/server/actions.ts:20`, `src/features/scribe/server/actions.ts:30`, both calling `getPracticeContext()`.

The consequence: a cabinet component dropped onto the platform surface **compiles, renders, and silently acts on the operator's own (non-existent) practice** rather than the target one. There is no type error and no runtime error — just wrong behaviour. This is the single biggest structural obstacle to platform↔cabinet reuse, and it is invisible to review.

The one component that does it right is instructive: `src/components/features/platform/ReceptionActivationToggle.tsx:25` takes an explicit `practiceId: string` and threads it through (`:70,:91,:120`) — because it is the platform operating on *someone else's* practice, so the tenant had to become a parameter.

**Recommendation (post-v0, structural):** where a component is genuinely intended for both surfaces, make the tenant an explicit prop and the action an injected function, rather than an ambient session lookup. Do not do this repo-wide — do it for the components that actually need to cross.

Other blocking couplings, each cited:

| Component | Coupling | Why it cannot move |
|---|---|---|
| `scribe/Icd10Combobox.tsx` | `:6` imports `reviewIcd10`; `:90` calls it with `{visitId, fieldKey, codes}` | Owns its persistence to a *visit draft*. No `visitId` exists in an intake, a kiosk, or the builder preview. |
| `scribe/MedicationLines.tsx` | `:5`, `:162` `reviewMedicationLine({visitId, fieldKey, lineIndex, action})` | Per-line state lives server-side in `tier2.note_drafts`. No controlled-value mode. |
| `scribe/FieldReview.tsx` | `:10`, `:212` prop `entry: ReviewFieldEntry` | Bound to the review record shape (`value`/`confidence`/`evidence`/`status`/`lineStatuses`/`aiValue`), not to a form value. |
| `intake/IntakeForm.tsx` | `:7` `submitIntake`; `:16` `token: string` | Token-scoped submission. A kiosk reuse needs a different submit path. |
| all `components/features/platform/*` | e.g. `DefaultTemplatesTable.tsx:6-10` | Call tier1 super-admin actions; a cabinet user is rejected server-side. |

---

## 4. The schema-driven form renderer — answered directly

The brief asks whether **one** schema-driven renderer can serve the cabinet form builder, the patient pre-visit form, the in-office device flow, and the platform template editor. Answering each, with what prevents it where it does not.

### 4.1 What exists

`src/components/features/form-renderer/FormRenderer.tsx` (84 lines) + `FieldInput.tsx` (248 lines).

**Props** (`FormRenderer.tsx:21-31`): `schema: FormSchema` · `onSubmit` · `submitLabel` (default `"Trimite"`) · `disabled` · `idPrefix` · `initialValues` (merged over defaults, **read at mount only**, `:46`).

**Field types** — exactly the nine in `FIELD_TYPES`: `section` (`FieldInput.tsx:80-87`), `text` (`:90-101`), `textarea` (`:103-114`), `number` with unit suffix (`:116-136`), `date` (`:138-151`), `checkbox` (`:153-164`), `select` (`:166-186`), `scale` as a radiogroup (`:188-220`), `multiselect` (`:222-246`).

**Not present:** no submit-error surface, no success state, no multi-step paging, no conditional visibility, no autosave, no `onChange`/controlled mode, no `readOnly` mode, no per-field status.

**Consumers — four, not three:**
1. `src/components/features/intake/IntakeForm.tsx:59` — patient pre-visit
2. `src/components/features/form-builder/PreviewPane.tsx:22` — builder preview
3. `src/components/features/scribe/ManualNote.tsx:176` — physician manual note
4. `src/app/dev/forms/page.tsx:113` — dev page, and notably the **only** place a `red_flag` field is exercised (`:92`)

### 4.2 Cabinet builder preview + patient pre-visit + kiosk — **yes, today**

The builder preview and the patient intake already run the identical `FormRenderer` over the identical `FormSchema`. A kiosk flow is the intake with a different submit action and a reset-on-complete. The existing props (`submitLabel`, `disabled`, `idPrefix`, `initialValues`) already absorb the variation the three current consumers needed.

Genuine gaps for kiosk, all structural rather than visual: no multi-step paging with per-step validation, no idle reset. Both are additive props on the existing component.

**This half of the question is already solved, and the answer should be recorded as such** — it is unusual and worth protecting.

### 4.3 Platform template editor — **no, and the blocker is not the renderer**

**The platform form-template editor uses no renderer at all.** Its only UI is `src/components/features/platform/DefaultTemplatesTable.tsx`, mounted at `src/app/(platform)/platform/databases/page.tsx:59`, and its editor is a **raw JSON textarea** — `:226-237` (`NMTextarea rows={14}` holding `JSON.stringify(row.schema, null, 2)`, seeded at `:162`, with a literal string for new templates at `:123`). The header comment at `:22-26` makes it deliberate: *"Deliberately JSON-first: this is an internal curation surface."*

**The consequence is worth stating plainly:** the platform operator authors schemas they cannot see rendered, and the only correctness feedback is `validateForPublish` on save (`src/features/platform/server/formTemplates.ts:8`). That validator *is* the same one the cabinet builder uses, so the definition gate is shared — but nothing checks that the schema renders sensibly, and these are the templates every practice copies at onboarding.

Three specific blockers, in order of difficulty:

1. **`FormRenderer` only renders a *valid* `FormSchema`; the editor's working state is a possibly-invalid JSON `string`** (`DefaultTemplatesTable.tsx:40` `schemaJson: string`). Live preview needs the parse-and-report-issues step. **This already exists** — `BuilderShell` + `PreviewPane`, which even handles the zero-field case (`PreviewPane.tsx:15-20`).
2. **`BuilderShell` is practice-coupled, not renderer-coupled.** It imports the cabinet's template actions (`@/features/forms/server/actions`, which call `getPracticeContext()` at `:20`). Reusing it on the platform means injecting the save/publish path as props instead of importing it — a data-flow change, not a rendering one. This is §3's invisible coupling, concretely.
3. **`FormSchema.locale` is `z.literal("ro")`** (`src/features/forms/schema.ts:92`). Fine today; a hard stop for any multi-locale surface.

### 4.4 The scribe review pane — **no, and it should not be**

This is a fourth surface the brief does not list, and the honest answer is that unifying it would be wrong. The review pane needs **eleven** capabilities `FormRenderer` does not have, of which six are data-model-level, not cosmetic:

| # | Capability | Evidence | Structural? |
|---|---|---|---|
| 1 | Per-field lifecycle status `pending\|confirmed\|edited\|rejected` | `FieldReview.tsx:29-41` | **yes** |
| 2 | AI provenance — `confidence` with a 0.6 low threshold, plus `evidence` as a verbatim transcript quote | `:245`, `:277-287`, `:316-319`, `:330-333`, `:349-353` | **yes** |
| 3 | Original-value retention — `aiValue` frozen on first edit for the FR-014 edit-distance metric | `src/features/scribe/server/review.ts:344` | **yes** |
| 4 | Per-field read/edit toggle | `:299-305` | no |
| 5 | Whole-surface `readOnly` for a confirmed visit | `:216` | no |
| 6 | Roving keyboard focus across fields with Enter/E/R/Tab semantics, and per-editor key isolation | `ReviewView.tsx:171-200`; `FieldReview.tsx:123`, `Icd10Combobox.tsx:111-114`, `MedicationLines.tsx:67` | no |
| 7 | Per-field immediate persistence, optimistic with rollback — not one form submit | `ReviewView.tsx` `persist` | **yes** |
| 8 | Composite value types outside the `FormSchema` value contract — `Icd10Selection[]`, `MedicationLine[]` | `FieldReview.tsx:6-9`, `:47-77`; no schema for either in `src/features/forms/values.ts` | **yes** |
| 9 | Sub-item (line) state with per-line confirm/edit/reject/add | `MedicationLines.tsx:148-183` | **yes** |
| 10 | Catalogue-backed entry with a server round-trip on select | `searchIcd10`, `searchMedicines` | no |
| 11 | Action gating derived from safety type | `FieldReview.tsx:242-257` | no |

**Verdict: the separation is correct and should be preserved.** Merging would mean extending `buildFormValuesSchema` with safety-typed value shapes that currently live only in `src/lib/ai/extraction/extract.ts`, to serve one consumer. That is the wrong trade.

### 4.5 Safety-typed fields — the census's most important answer

**The behaviour is attached to the review *surface*, not to the field *type*.** Full analysis in `audit-findings.md` S-2; the component-level facts:

`SAFETY_TYPES = ["icd10","medication","red_flag"]` (`src/features/forms/schema.ts:24`) attaches to a field as `safetyType?` (`:52`). **The schema attaches a label and nothing else** — no `superRefine` constraining which base `type` may carry which `safetyType`, no value-shape implication, no registry mapping a safety type to a component or validator. Every consumer re-derives the meaning with its own `if`.

**`FieldInput.tsx` reads `safetyType` zero times** — verified. Its own header says so (`:20-22`).

The client guards are duplicated verbatim three times each — the medication bulk-confirm rule exists at `FieldReview.tsx:248-254`, `ReviewView.tsx:127-133`, and `src/features/scribe/server/review.ts:309-316`. Each site comments that it mirrors the server guard, so the duplication is deliberate; but there is no shared constant.

**The codebase already contains the pattern that should have been used.** `src/features/scribe/review-gate.ts` is a pure `(schema, fields)` function imported by *both* client and server, existing precisely so "the button and the server never disagree." It covers the confirm gate only. The confirm/reject/edit guards were never given the same treatment.

**That is the recommendation in one sentence: extend the `review-gate.ts` pattern to the remaining safety guards, and give `FieldInput` a safety-type branch — rather than inventing a new abstraction.**

---

## 5. Ranked reuse candidates

Ranked by benefit-to-risk.

> **Superseded in part, 30 July 2026.** Audit decision D-1 adopted `docs/patient-record-implementation-en.md` as v0 scope. That document specifies at `:419-436` that *"the safety behaviour travels with the type"*, with twelve field types and their bound behaviours. **R-1 is therefore no longer a post-v0 refactor — it is v0 architecture (`implementation-plan.md` W2), and the specification supplies its contents. R-2 becomes its prerequisite.** R-3, R-4 and R-5 remain post-v0 as written below.

### R-1 · Give `FieldInput` a safety-type branch — highest benefit, moderate risk 🔴

| | |
|---|---|
| **Duplication today** | None — this is *missing* behaviour, not duplicated behaviour. `FieldInput.tsx` renders `safetyType: "medication"` and `"icd10"` fields as their base input type. |
| **Why it ranks first** | Shipped starter templates carry safety-typed fields (`starters/index.ts:44`, `starters/cardiology.ts:99,107`) and are rendered by `FormRenderer` on the **patient intake** — an unauthenticated-token surface. The safety type is a promise that silently evaporates on the surface where it matters most. |
| **Proposed abstraction** | A safety-type → renderer registry consulted by `FieldInput`, so any component rendering the type inherits its behaviour. Read-only/declaration variants for the patient side; the existing editors stay on the review side. |
| **Surfaces served** | C, U, plus a future kiosk |
| **Blast radius** | `FieldInput.tsx` (one file, additive), `values.ts` (validator branch), plus deciding what "medication" means on a patient-facing surface — a **product** question, not only a code one. |
| **Safe post-v0?** | Yes as a refactor. But the underlying gap is a v0.x safety item — see `implementation-plan.md`. |

### R-2 · Extend `review-gate.ts` to all safety guards — high benefit, low risk

| | |
|---|---|
| **Duplication today** | The medication confirm/reject and ICD-10 raw-terms rules each exist three times: `FieldReview.tsx:248-257`, `ReviewView.tsx:127-144,153-169`, `review.ts:309-340`. |
| **Proposed abstraction** | Move each rule into `src/features/scribe/review-gate.ts` as a pure predicate imported by client and server — exactly the existing pattern. |
| **Blast radius** | Three files. No signature changes. **The server checks stay** — this removes duplicate *derivation*, never the enforcement. |
| **Safe post-v0?** | Yes. Lowest-risk item on this list. |

### R-3 · `usePagedSearch` hook — clear benefit, low risk

| | |
|---|---|
| **Duplication today** | `src/components/features/platform/MedicinesTable.tsx:69-121` and `LabTestsTable.tsx:41-92` are identical line-for-line modulo identifiers: same nine `useState` slots, same `seq` ref, same 200 ms debounce with out-of-order-response drop, same `.finally` loading reset, same page-1 filter reset (`:108-112` ≡ `:78-82`), same `toggleSort` (`:113-119` ≡ `:83-89`), same `totalPages` (`:121` ≡ `:92`), same pager (`:213-226` ≡ `:188-201`), same loading cell (`:186` ≡ `:164`). |
| **What differs** | The fetcher, the `COLUMNS` array, the filter names, the row renderer. **All incidental.** |
| **Proposed abstraction** | `usePagedSearch(fetcher, initialFilters)` + a columns-driven table, leaving only the row renderer per table. |
| **Also worth noting** | Neither uses `ui/table`, while `ClientsTable`/`UserAccountsTable` do — **three table idioms in one directory.** Consolidating is a separate, larger decision. |
| **Surfaces served** | P (both), extensible to C |
| **Blast radius** | Two files + one new hook. Contained. |

### R-4 · `useCatalogueSearch` for the two comboboxes — moderate benefit, and it fixes a real divergence

| | |
|---|---|
| **Duplication today** | `Icd10Combobox.tsx:46-81` and `MedicineCombobox.tsx:38-75` share the same skeleton: `query`/`hits`/`searchSeq`, 250 ms debounce, `q.length < 2` gate, sequence-number stale-drop, `visible` gate, combobox ARIA wiring, `pick()` clearing state. `MedicineCombobox`'s own header says *"Same interaction model as Icd10Combobox."* ~35 lines duplicated verbatim. |
| **Essential differences — keep these** | `Icd10Combobox` is multi-select and owns its save action (`:83-106`); `MedicineCombobox` is single-pick, fires `onPick` upward, and adds two-level DCI grouping (`:91-130`) plus nomenclature attribution (`:132-139`). |
| **Incidental — and a genuine defect** | `Icd10Combobox` has roving ArrowUp/Down/Enter/Escape keyboard navigation (`:171-185`); **`MedicineCombobox` has none.** That asymmetry was introduced by the copy, not by a requirement — the medication picker is the *less* accessible of the two, on the safety-typed path. Extracting the shared hook fixes it as a side effect. |
| **Note** | `src/components/nm/combobox.tsx:36-63` is a **third** filter-plus-arrow-key combobox (in-memory options), used by neither. Fold into the same decision. |
| **Blast radius** | Two files + one hook. Verify keyboard behaviour on both afterwards. |

### R-5 · A shared `EmptyState` — low benefit, near-zero risk

One local `EmptyState` exists, at `src/components/features/patients/ClinicalPanels.tsx:9`, used only inside its own file. Roughly 32 other sites inline the copy — `ClientsTable.tsx:24`, `UserAccountsTable.tsx:16`, `DefaultTemplatesTable.tsx:135`, `TemplateList.tsx:264`, `TodayAppointments.tsx:33`, `ReviewQueue.tsx:50`, `TaskList.tsx:89`, `LabResultsPanel.tsx:143,532`, `PatientsView.tsx:239-240`, `MedicationLines.tsx:188`, and others. Purely incidental. Promote the existing component; do it opportunistically as files are touched, not as a sweep.

### R-6 · Reconcile `ui/` and `nm/` — deferred, and deliberately

Nine of eleven `nm/` components have a `ui/` twin: button, card, dialog, input(+textarea), select, switch, tabs, combobox, otp. `nm/dialog.tsx:12-98` exports the same seven-part composition as `ui/dialog.tsx`. **No structural capability differs** — the split is by underlying primitive library. This is why five `ui/` files are dead (`dead-code-report.md` §2): `nm/` won, `ui/` was never pruned.

**Recommendation: delete the five unreachable `ui/` files (a `dead-code-report.md` item), and stop there.** Full consolidation touches every surface for no structural gain and edges toward the design system, which is out of scope by constraint C2. Recorded so the duplication is a known, chosen state rather than an unexamined one.

---

## 6. Run plan for the exhaustive census

1. **Complete the usage map** — transitive closure already computed for `ui/`, `nm/` and `components/features/`. Extend to `src/features/*/components/` (only `assistant`) and to every `next/dynamic` site. *Low effort.*
2. **Prop-shape survey of the 60 action-coupled components** — for each, record whether the coupling is essential (owns persistence) or incidental (could take an injected action). This is the input to any serious cross-surface reuse work and the only step here that needs judgment at scale.
3. **Context-contract audit — promoted to first priority.** The contract is `SidebarContext` (`ui/sidebar.tsx:44`), `BreadcrumbTrailContext` (`nav/breadcrumb-tabs.tsx:19`) and `TooltipProvider` (`ui/tooltip.tsx`); `CalendarContext` (`schedule/calendar/context.tsx:128`) is cabinet-only. **The audit originally counted two and the missing third crashed the platform surface in production use** (§2 correction). Enumerate every provider each shared component transitively requires, and make the contract explicit rather than implicit — a typed shell wrapper, or a dev-mode assertion — so a shell that satisfies part of it fails loudly instead of at render time. This is cheap and it is the only item here with a demonstrated failure.
4. **Duplicate-logic sweep** — the debounced-search-with-stale-drop pattern appears **five** times (`MedicinesTable:82-105`, `LabTestsTable:54-76`, `Icd10Combobox:56-70`, `MedicineCombobox:47-66`, `MedicineBrowser.tsx:22`). Note that `MedicineCombobox` handles the short-query clear *inside* the timer (`:46-52`) rather than returning early — **a real behavioural divergence from copy drift.** Extend the sweep to list/table, modal, and pagination patterns.
5. **Safety-type registry design** — R-1, after the product question ("what does a medication field mean on a patient-facing surface?") is answered.

**Sequencing note:** R-2 before R-1. Consolidating the guards first gives the safety-type registry a single, tested source of truth to build against, rather than three copies to reconcile mid-refactor.
