# Dead-code report — method, worked examples, run plan

> **Scope decision:** this document ships the detection **method** plus **worked examples with full evidence**, and a **run plan** for the exhaustive sweep. The expensive full pass runs only after the method is approved.
>
> **Nothing was deleted.** Every item below is a *candidate*. A human decides.
>
> **What is not dead code:** anything specified in an approved document but not implemented is *unimplemented scope*, not dead code. Those items live in `audit-findings.md` §4.1 and are excluded here by rule — including the entire `patient-record-implementation-en.md` schema.

---

## 1. Method

### 1.1 The detection passes

| Pass | Technique | Catches |
|---|---|---|
| **P1 · Import graph** | For each exported symbol, `grep -rlw <name>` across `src/ services/ scripts/ tests/ instrumentation*.ts`, excluding the defining file | unreferenced exports |
| **P2 · Raw-SQL names** | Repeat P1 with the **snake_case** form. This repo uses `db.execute(sql\`…\`)` heavily, so a Drizzle object can be unused while the table is hammered | false positives on schema objects |
| **P3 · Route registration** | `find src/app -name "page.tsx" -o -name "route.ts" -o -name "layout.tsx"` and check each is reachable from a nav/link/redirect | orphaned routes |
| **P4 · Dependency usage** | For each `package.json` entry, search `src/ services/ scripts/ tests/` **plus** config files **plus** CSS `@import` **plus** `import()` call sites | unused deps |
| **P5 · Column reachability** | Every column in the Drizzle schemas, searched by both camelCase and snake_case | dead columns |
| **P6 · Test-subject liveness** | For each test file, confirm its subject module exists and that the **contract it asserts** still exists | obsolete tests |
| **P7 · Env-var reachability** | Every var in `.env.example` and `.env.local`, searched as a literal | stale config |

### 1.2 The defeat list — applied before any candidate is reported

A naive reference search produces confident wrong answers in this codebase specifically. Each of these was checked:

| Defeat | Real instance found here |
|---|---|
| **Dynamic `import()`** | `src/features/assistant/wake/porcupine.ts:50-51` dynamically imports both `@picovoice/*` packages; `src/components/features/lab/PdfViewer.tsx:31` dynamically imports `pdfjs-dist`. All three look unused to P4. |
| **CSS `@import`** | `tw-animate-css` is used only at `src/app/globals.css:2`. Invisible to a `.ts` search. |
| **SDK convention env reads** | `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_*`, `INNGEST_EVENT_KEY` have zero literal code references — the SDKs read `process.env` internally. **False positives, listed so nobody rediscovers them.** |
| **CLI-only packages** | `shadcn` and `drizzle-kit` have no import sites; they are driven by `components.json` and npm scripts. |
| **Build/type tooling** | `tailwindcss`, `@tailwindcss/postcss`, `eslint*`, `typescript`, `@types/*` are referenced from `postcss.config.mjs`, `eslint.config.mjs`, `tsconfig.json`. |
| **Next.js file-system routing** | `page.tsx` / `route.ts` / `layout.tsx` are never imported; the framework registers them by path. |
| **`"use server"` RPC boundary** | Every export of a `"use server"` file becomes a build-time-hashed action endpoint. Zero imports *does* mean unreachable — but there is no string key to grep for, so these are **candidates, not proven dead**. |
| **Object-spread DB writes** | A sync engine inserting a parsed record by spread would make a column invisible to both P1 and P2. Flagged where relevant. |
| **Applied migrations are immutable history** | A comment or column in an applied migration is never "dead code". `db/migrations/` is out of scope for deletion entirely. |

### 1.3 Confidence definitions

- **HIGH** — every pass returned zero, every defeat checked, and the symbol has no plausible dynamic reachability.
- **MEDIUM** — zero references, but it sits behind a `"use server"` boundary, or looks like a *half-wired feature* rather than a leftover.
- **LOW** — reachable by a mechanism the search cannot see. Nothing in this report is LOW; anything that would be is simply not reported.

---

## 2. Worked examples

Seven candidates, spanning every category, with full evidence.

### W-1 · `DEEPGRAM_API_KEY` in `.env.local:48` — **HIGH** · delete now, and rotate

| | |
|---|---|
| **Location** | `.env.local:48` |
| **Type** | superseded implementation → stale secret |
| **Evidence** | `grep -rw DEEPGRAM_API_KEY src services scripts tests` → **0 hits**. Not present in `.env.example`. Deepgram was fully replaced by ElevenLabs; every remaining `deepgram` mention in `src/` is a doc comment explaining why the current code looks the way it does (`src/lib/stt/scribe-batch.ts:7,12,13`, `scribe-realtime.ts:6,10`, `src/app/api/webhooks/elevenlabs/stt/route.ts:13,21`). There is no `src/lib/stt/deepgram*.ts`, no `DEEPGRAM_API_URL` reader, no provider switch. |
| **Risk of removal** | None functional. |
| **Recommendation** | **Delete the line and rotate the key.** It holds a live-looking vendor credential for a vendor no longer in use. This is the one item in the report that is a security hygiene issue rather than tidiness — it appears as **H-10** in `audit-findings.md`. |

### W-2 · `@supabase/ssr` — **HIGH** · delete now

| | |
|---|---|
| **Location** | `package.json:31` (a runtime `dependency`) |
| **Type** | unused dependency |
| **Evidence** | `grep -rn "@supabase/ssr"` across the repo → hits only in `package.json` and an unrelated agent-skill doc. All three real Supabase call sites import `@supabase/supabase-js`: `src/lib/storage/browser.ts:1`, `src/lib/storage/client.ts:3`, `src/app/dev/capture-test/CaptureTestClient.tsx:4`. |
| **Why it is genuinely unused** | `@supabase/ssr` exists for Supabase **auth** session handling. Auth here is Clerk; Supabase is used for **storage only**. The package has no role by construction. |
| **Risk of removal** | None. |
| **Recommendation** | Delete now. Also consider moving `shadcn` from `dependencies` to `devDependencies` — it is a CLI and currently ships into production install trees. |

### W-3 · `scrapeLabSource` + `LAB_SOURCES` — **HIGH** · delete after v0

| | |
|---|---|
| **Location** | `src/features/lab/scrape.ts:139-143` |
| **Type** | superseded implementation |
| **Evidence** | A dispatcher — `source === "synevo" ? scrapeSynevo() : scrapeMedlife()`. Every caller bypasses it and invokes the two functions directly: `src/inngest/sync-lab.ts:17,29`, `scripts/scrape-lab-synevo.ts:7`, `scripts/scrape-lab-medlife.ts:7`. |
| **Risk of removal** | Low, with one check: the `LabSource` **type** is derived from `LAB_SOURCES`. Confirm the type is not re-exported and consumed elsewhere before removing the const. |
| **Recommendation** | Delete after v0, together, once the type dependency is confirmed. |

### W-4 · `invoices.siui_status` / `siui_export_id` — **HIGH** unused, **keep** anyway

| | |
|---|---|
| **Location** | `db/migrations/0036_invoices.sql:23-25`; `src/lib/db/tier1/schema.ts:757-758` |
| **Type** | abandoned feature — forward-declared, never built |
| **Evidence** | `grep -rn -i siui` across the whole repo. The columns are referenced by **exactly two lines: their own Drizzle declarations.** No read, no write, no filter, no index (the only invoice index is `invoices_practice_status_idx`, on `status`). The only other SIUI mentions are `tests/e2e/patient-journey.spec.ts:42` (a comment noting TASK-068 is blocked) and documentation. |
| **Risk of removal** | None in code — but dropping the columns costs a future migration to re-add them, and they are a *deliberate* placeholder for TASK-068. |
| **Recommendation** | **Keep the columns, document them as reserved.** The cheapest honest cleanup is removing the two Drizzle lines while leaving the columns in place; that breaks nothing and stops the schema advertising a capability that does not exist. |
| **Why this one matters beyond itself** | These columns are the repo's own evidence of what pre-building against an unpublished specification costs: dead for over a year, and cited as such in `state-platform-alignment.md` §3.4 and `implementation-plan.md` to argue *against* adding CNAS columns in v0. |

### W-5 · `withPracticeContext` — **MEDIUM** · decide deliberately, do not quietly delete

| | |
|---|---|
| **Location** | `src/lib/db/session.ts:95-101` |
| **Type** | superseded implementation |
| **Evidence** | Zero call sites. Every caller uses `runWithAuditedPracticeContext` directly. |
| **Risk of removal** | **This is the interesting one.** It is named as the canonical API in **two governance documents** — `TIER2_ALLOWLIST.md:10` and `docs/product-roadmap.md:68` ("All tier2 access goes through this"). |
| **Recommendation** | Do not treat as dead code. Resolve the contradiction first: either the docs are stale (delete the function, fix the docs) or it is the intended front door (adopt it, or delete it and stop claiming it). Either way this is a *decision*, and a cleanup that leaves the governance docs describing a removed function would be worse than the current state. |

### W-6 · `pinMedicine` and `reconfirmNextAppointment` — **MEDIUM** · half-wired features, ask before deleting

| | |
|---|---|
| **Locations** | `src/features/medicines/server/actions.ts:48-65`; `src/features/reception/server/reconfirm.ts:81-…` |
| **Type** | abandoned feature (both `"use server"`) |
| **Evidence** | `pinMedicine`: `grep -rw pinMedicine src services scripts tests docs` → one hit, its own definition. The route-relocation plan (`docs/superpowers/plans/2026-07-16-…md`) explicitly said "do NOT touch `pinMedicine`", so it survived a refactor — and now has no UI. `reconfirmNextAppointment`: its sibling `classifyReconfirmReply` **is** used (`src/features/reception/server/agent.ts:22`); only the DB-writing half is orphaned. |
| **Risk of removal** | Removing `pinMedicine` drops the formulary pin/unpin capability (check `setPinned` in `formulary.ts` for other callers first). `reconfirmNextAppointment` looks like an incomplete reconfirm flow, not a leftover. |
| **Recommendation** | **Product question, not a cleanup question.** Ask whether the feature was abandoned or merely never given a button. Delete only after that answer. |

### W-7 · `tests/isolation/reception-agent.test.ts` — **HIGH** obsolete · **rewrite, do not delete**

| | |
|---|---|
| **Location** | `tests/isolation/reception-agent.test.ts` — `:234`, `:313`, `:362`, `:408` |
| **Type** | obsolete test — asserts a removed contract |
| **Evidence** | The test scripts the model to emit `book` (`:234,:313,:408`) and `cancel` (`:362`). The agent's live tool set is `list_providers`, `list_slots`, `stage_booking`, `stage_reschedule`, `stage_cancellation`, `commit_action`, `get_cabinet_info`, `handoff` (`src/features/reception/server/agent.ts:69-159`), and the dispatcher `switch` (`:309-445`) has **no `book` and no `cancel` case**. `grep -rln stage_booking tests/` → no test file references the current tool set at all. |
| **Risk of removal** | **High, and this is why it leads the recommendation.** At `:348-375` the file holds the cross-tenant "victim booking" isolation assertion — one of the FR-032 guarantees CI treats as blocking. It is asserting that guarantee against a booking contract that was *deliberately replaced* because the one-shot version let the model report success without committing (see the incident comment at `agent.ts:726-736`). |
| **Recommendation** | **Rewrite against `stage_booking` / `commit_action`.** Deleting removes the only coverage of reception booking, cross-tenant ownership and handoff — on exactly the invariants the replacement was built to protect. This is **H-5** in `audit-findings.md` and a v0.x work item. |
| **Open question** | `[UNKNOWN]` whether the file currently passes, fails, or is skipped. It needs a live DB via `.env.local`; no tests were run in this audit. |

### Also found — one-line items with the same evidence quality

- **`TWILIO_WHATSAPP_NUMBER`** (`.env.example:138`) — **MEDIUM-HIGH**. Zero code references. Superseded by per-cabinet sender resolution read from the DB (`src/features/reception/server/messages.ts:271`). Delete the line.
- **Five unused `ui/` primitives** — `combobox`, `input-group`, `input-otp`, `tabs`, `textarea` in `src/components/ui/`. Reachable only from `src/app/dev/ui/page.tsx` and from each other. See `component-reuse-map.md` §2 for why: the parallel `nm/` set won and `ui/` was never pruned. **Delete after v0**, together, as one decision about which primitive library is canonical.
- **`onboarding/{Wizard,Stepper,OperationalStep}` and `tasks/TaskList`** — zero surface reachability. `TaskList` has no importer at all; the onboarding trio is imported only from `src/app/onboarding/page.tsx`, which sits outside all four route groups. `[UNKNOWN]` whether that route is still linked — verify before acting.
- **Ingested-but-never-read medicine columns** — `price_producer`, `price_wholesale`, `notif_number`, `notif_series`, `notif_year` (`src/lib/db/tier1/schema.ts:598-641`). **Blocked on a check:** the ANMDMR sync may write these via object spread, which defeats both P1 and P2. Read `src/features/medicines/sync/parse.ts` and `engine.ts` write paths before touching any of them. **Keep `source_snapshot_id`** regardless — it is provenance lineage, and losing it costs traceability of which sync run produced a row.

---

## 3. Clean bills of health

Worth recording, because absence of findings is itself a finding and stops the next person re-running the search.

| Area | Result |
|---|---|
| **Pre-`0019` single-role remnants** | **Clean, HIGH confidence.** `grep -rn "'owner'\|\"owner\"" src/ tests/` → 0. `grep -rn "role === 'admin'"` → 0. No compatibility shim, no dead enum, no unused mapping helper. `ClinicalRole` includes `receptionist`, matching `0050`. The two-dimensional model in `src/lib/auth/capabilities.ts:1-27` is the only model, and all four predicates are referenced. |
| **Route relocation (`/platform/databases`)** | **Clean, HIGH confidence.** No orphaned route directory. `MEDICINES_ADMIN_CLERK_IDS` / `isMedicinesOperator` appear only in the plan documents, never in `src/` or `.env.example` — the plan's own verification grep passes. Every relocated component has exactly one live importer. |
| **Deepgram code** | **Clean apart from W-1.** No dead module, no dead branch, no unused import — only doc comments (keep them, they are load-bearing) and one stale secret. |
| **Other test files** | Every other file in `tests/isolation/` and `tests/unit/` has a live subject, including `member-roles-migration.test.ts` and `session-context-2d.test.ts` (both current for `0019`) and `stt-scribe-batch.test.ts` (covers the live ElevenLabs path). |
| **Over-exported but used** | ~15 symbols initially flagged were discarded as *over-exported, not dead* — they have in-file callers: `diffMedicines`, `evaluateStaleness`, `QUICK_REPLIES`, `formSchema`, `FIELD_TYPES`, `SAFETY_TYPES`, `MATCH_THRESHOLD`, `TREND_MONTHS`, `MASS_CHANGE_MIN_ROWS`, `getStripe`, `validateMedicationLine`, `listAvailableNumbers`, `normalizeOptOutValue`, `READ_TOOLS`, `WRITE_TOOLS`. Reducing their visibility is a tidiness question, not a removal one. |

---

## 4. Run plan for the exhaustive sweep

Ordered by yield per unit of risk. Steps 1–3 are mechanical and safe to automate; 4–6 need judgment.

| # | Step | Method | Est. yield |
|---|---|---|---|
| 1 | **Dependency sweep** | P4 across all 55 `package.json` entries, defeat list applied. Partially done — `@supabase/ssr` found. | low volume, zero risk |
| 2 | **Env-var sweep** | P7 across `.env.example` and `.env.local`. Two found. | low volume, one security item |
| 3 | **Column sweep** | P5 + P2 across both Drizzle schemas. **Gate:** read `src/features/medicines/sync/{parse,engine}.ts` first to rule out spread writes. | ~10 columns |
| 4 | **Unreferenced-export sweep** | P1 + P2 over `src/lib/` and all `src/features/*/server/`, then hand-classify each survivor as *dead* / *over-exported* / *half-wired feature*. ~13 candidates surfaced from a partial pass. | highest volume |
| 5 | **Route + component reachability** | P3 plus a transitive import closure from every route group. Partially done in `component-reuse-map.md` §2 — the `ui/` five and the onboarding trio came from it. | medium |
| 6 | **Test-contract audit** | P6, but asserting **contract liveness**, not just module existence. W-7 was found this way and a filename check alone would have missed it. Apply to all 67 isolation tests. | low volume, **highest severity** |

**Two rules for whoever runs it.**

First: run step 6 before steps 1–5. W-7 proves the point — an obsolete test is more dangerous than an unused export, because it reports safety that is not there, and it is the only category here where "dead code" can actively mislead.

Second: nothing on this list should be deleted in the same commit as anything else on it. Each removal wants its own reversible commit, so a mistaken one costs a revert rather than an investigation.
