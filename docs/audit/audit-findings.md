# Audit findings — system inventory, traceability, safety invariants

> **Audit date:** 30 July 2026 · **Method:** read-only. No source file, migration, style file, token or component was modified.
> **Evidence rule:** every claim below cites a file and line range, a document section, or a URL with an access date. Inferences are marked `[INFERRED]`; unverified items are marked `[UNKNOWN]`.

---

## 0. Read this first — three safety findings

These are stated at the top rather than in a table because two of them are promises the product makes to a physician that the runtime does not keep, and the third means a test suite is asserting a contract that was deliberately removed.

### S-1 · `red_flag` is a safety type that does nothing 🔴

The form builder tells the authoring physician, in Romanian, that a `red_flag` field means:

> *"Orice valoare pozitivă creează automat o escaladare către medic."* — "Any positive value automatically creates an escalation to the physician."
> `src/components/features/form-builder/Canvas.tsx:35`

**No such escalation exists.** Every occurrence of `red_flag` in `src/` is a declaration, a label, or a prompt hint — never a consumer:

| Location | What it is |
|---|---|
| `src/features/forms/schema.ts:24` | the enum constant |
| `src/features/forms/builder.ts:46,65,115` | default field, display label, key generator |
| `src/components/features/form-builder/PropertyPanel.tsx:28` | the dropdown option |
| `src/components/features/form-builder/Canvas.tsx:35` | **the promise quoted above** |
| `src/lib/ai/extraction/promptBuilder.ts:79` | appends a sentence to the AI field description |
| `src/lib/ai/prompts/form-drafting.ts:20,78` | tells the drafting model when to apply the tag |
| `src/features/forms/starters/cardiology.ts:89` | **a shipped starter template uses it** |
| `src/app/dev/forms/page.tsx:92` | dev kitchen-sink page |

There is no notification, no task creation, no server check, no Inngest job keyed on `red_flag`. Verified: `grep -rn "red_flag" src/` returns exactly the eleven lines above, and none of the escalation machinery (`src/features/notifications/server/notify.ts`, `src/inngest/classify-followup-response.ts`, `src/features/reception/server/agent.ts` handoff) references it.

**Why this ranks first:** the cardiology starter (`cardiology.ts:89`) ships a red-flag field to every practice that adopts it. A physician builds a form, reads the builder's own explanation, and reasonably believes a positive alarm sign will reach them. It will not. This is not a missing feature — it is a UI making a safety claim the system does not honour.

**Cheapest honest fix:** delete the sentence at `Canvas.tsx:35` and the `red_flag` option at `PropertyPanel.tsx:28` until an escalation path exists. That is a one-line copy change, not an implementation. Implementing escalation is the larger, later option.

### S-2 · Safety types are attached to the review surface, not to the field 🔴

The brief asks specifically whether safety behaviour attaches to the field *type* — so it cannot be lost by reuse — or is re-implemented per usage. **It is re-implemented per usage, and one major consumer implements none of it.**

`src/components/features/form-renderer/FieldInput.tsx` — the shared schema-driven renderer — **never reads `field.safetyType`.** Verified: `grep -n "safetyType" src/components/features/form-renderer/FieldInput.tsx` returns zero hits. The file says so itself at `:20-22`, noting safety behaviours "layer on top in later phases; here they render as their base input type."

The consequence is concrete. `FormRenderer` is used by:
- the patient pre-visit intake — `src/components/features/intake/IntakeForm.tsx:59`
- the form-builder preview — `src/components/features/form-builder/PreviewPane.tsx:22`
- the physician manual note — `src/components/features/scribe/ManualNote.tsx:176`
- a dev page — `src/app/dev/forms/page.tsx:113`

and the shipped starter templates carry safety-typed fields:
- `src/features/forms/starters/index.ts:44` — `safetyType: "medication"`
- `src/features/forms/starters/cardiology.ts:99` — `safetyType: "icd10"`
- `src/features/forms/starters/cardiology.ts:107` — `safetyType: "medication"`

So the **same field, in the same schema**, is a hard-gated per-line confirmation flow in the scribe review pane and a plain text box in the patient intake and the manual note. `src/features/forms/values.ts` has no safety-type branch either, so the generated zod validator treats them as their base type.

**What is genuinely well enforced, and should be said as loudly:** on the scribe path, the invariants hold *server-side* and cannot be bypassed by a crafted request —
- per-line medication confirmation, bulk rejected: `src/features/scribe/server/review.ts:309-316` (confirm) and `:332-340` (reject)
- medication line writes re-canonicalise the drug name from `tier1.medicines`, never trusting client text: `review.ts:442-452`
- ICD-10 codes re-validated against `tier1.icd10_codes` on every write: `review.ts:545-556`, and again on amendment at `src/features/scribe/server/confirm.ts:482-496`
- the AI is structurally prevented from emitting ICD codes at all — the extraction sanitiser strips code tokens, leaving only search terms: `src/lib/ai/extraction/extract.ts:110-122`

The defect is not that safety is weak where it was built. It is that safety was built into *one surface* rather than into the field type, and a second surface reuses the same schemas without it.

### S-3 · The reception-agent isolation test asserts a removed contract 🔴

`tests/isolation/reception-agent.test.ts` scripts the model to emit tools that **do not exist**:

| Test line | Tool emitted | In `agent.ts`? |
|---|---|---|
| `:234`, `:313`, `:408` | `book` | **no** |
| `:362` | `cancel` | **no** |

The agent's live tool set (`src/features/reception/server/agent.ts:69-159`) is `list_providers`, `list_slots`, `stage_booking`, `stage_reschedule`, `stage_cancellation`, `commit_action`, `get_cabinet_info`, `handoff`. The dispatcher `switch` (`agent.ts:309-445`) has no `book` and no `cancel` case. No test file anywhere references `stage_booking` — verified by `grep -rln stage_booking tests/`.

This matters more than ordinary test rot because of *which* test it is. At `:348-375` the file contains the cross-tenant "victim booking" isolation assertion — one of the FR-032 tenant-isolation guarantees CI treats as blocking (`.github/workflows/ci.yml`). It is asserting that guarantee against a booking contract that was deliberately replaced by the stage → read-back → explicit-confirmation → `commit_action` design, precisely because the one-shot contract allowed the model to report success without committing (the behaviour documented in the comment block at `agent.ts:726-736`).

**Recommendation: rewrite, do not delete.** Deleting removes the only coverage of reception booking, cross-tenant ownership and handoff.

#### Resolved 30 July 2026 — and the answer is worse than this finding assumed

The `[UNKNOWN]` above (pass / fail / skipped) was settled empirically during W0-3 by running the pre-rewrite file against a live database:

```
Tests  3 failed | 4 passed (7)
  × 'any cardiologist' books the earliest slot across all doctors (US-011a)
  × a named doctor restricts slots to that doctor (US-011a)
  × a successful mutation blocks the Sonnet replay (no double booking)
```

The three `book` tests failed, as expected. **The ownership test passed — and that is the serious part.**

It could not have exercised the guard it claims to test. The script emits `cancel` (`:362`); the ownership check lives in `executeTool`'s `stage_cancellation` branch (`agent.ts:391`, calling `ownsAppointment`). With no `cancel` case in the dispatcher, `stage_cancellation` was never reached, so `ownsAppointment` never ran. The step-2 assertions (`result.ok === false`, `error.code === "GONE"`) never executed either — `lastToolResult` throws before them when no `tool_result` exists, and Vitest does not fail on assertions that never run. What remained was the closing check that the victim's appointment still read `booked` — which held trivially, because nothing had happened at all.

**So a CI-blocking cross-tenant isolation assertion was reporting green while running zero lines of the isolation code.** A failing test gets noticed; a test passing for the wrong reason does not. This is the sharpest available argument for the rule added to `implementation-plan.md` §3 — that no storage change lands before its guarding invariant has a passing test *against the new shape* — because this is precisely how a guard can appear covered while being untested.

**Status: fixed.** The rewritten file scripts only live tools and asserts the guard at stage time (a foreign `appointmentId` never reaches a committable row). 9 tests pass against a live database, including two new ones covering the stage/commit split that had no coverage of any kind before.

---

## 1. Reading log

Reproducibility record. Everything consumed during the audit.

### 1.1 Documentation read

**Root:** `README.md` (35 ln — status line "Phase 0 in progress" is stale, contradicted by `docs/product-roadmap.md:6`), `AGENTS.md`, `CLAUDE.md`, `TIER2_ALLOWLIST.md`.

**Core specs:** `docs/VISION.md` (92), `docs/product-vision.md` (280), `docs/prd.md` (1101), `docs/prd-en.md` (140 — a separate, earlier document), `docs/functional-spec-en.md` (378), `docs/process-flows-en.md` (205), `docs/customer-journey-en.md` (78), `docs/reports-and-notifications-en.md` (121), `docs/technical-architecture-en.md` (134), `docs/assistant-spec-en.md` (138), `docs/patient-record-implementation-en.md` (1165), `docs/product-roadmap.md` (517), `docs/app-guide.md` (374), `docs/cnas-esanatatea-mea-analysis-en.md` (385).

**Briefs:** `docs/brief-medicines-db.md` (575), `docs/brief-lab-catalogue.md` (306), `docs/brief-reception-agent.md` (330), `docs/reception-agent-setup-and-test.md` (285).

**Decisions (5):** `assistant-phi-and-persona.md` (signed off 2026-07-20), `cds-legal-review.md` (draft for counsel — blocking), `ios-capture.md` (awaiting device test), `patient-portability.md` (built dark, counsel pending), `stt-benchmark.md` (awaiting run).

**Compliance (2):** `dpa-register.md`, `dpia.md`. **Runbooks (7):** alerting, gdpr-requests, incident-outage, offboarding-export, phone-forwarding, pilot-onboarding, restore-drill. **Testing:** `manual-test-plan.md` (306). **Other:** `playbook-prospectare-conforma.md`, `demo-script.md`, `design.md`, `docs/superpowers/` (5 agent-generated plan/spec docs).

**Not read as specifications** (correctly excluded): `docs/loinc/` (vendored LOINC reference dataset), `docs/NeuralMed-Design-System/`, `docs/design/`, `docs/NeuralMed-Landing-Page-&-Application/` (design-tool export containing near-duplicate copies of `VISION.md`, `customer-journey-en.md`, `process-flows-en.md`, `product-vision.md`, `prd.md`). Style content excluded by constraint C2.

### 1.2 Code read

Repo root config (`package.json`, `tsconfig.json`, `next.config.ts`, `.github/workflows/ci.yml`, `.env.example`, `vitest.config.ts`, `vitest.isolation.config.ts`, `drizzle.config.ts`, `eslint.config.mjs`); all 58 migrations in `db/migrations/`; `db/README.md`; the Drizzle schemas (`src/lib/db/tier1/schema.ts`, `src/lib/db/tier2/schema.ts`); the DB clients and session layer (`src/lib/db/{tier1,tier2,audit}/client.ts`, `src/lib/db/session.ts`); auth (`src/proxy.ts`, `src/lib/auth/*`); the AI layer (`src/lib/ai/**`); reception (`src/features/reception/**`); schedule (`src/features/schedule/server/**`); scribe (`src/features/scribe/**`); forms (`src/features/forms/**`); assistant (`src/features/assistant/**`); portal (`src/features/portal/server/actions.ts`); platform (`src/features/platform/server/**`); billing and reports (`src/features/{billing,reports}/server/**`); lab (`src/features/lab/**`); `src/inngest/**`; the component tree under `src/components/` (structure only). Test inventory across `tests/` (126 files).

### 1.3 External sources

See `state-platform-alignment.md` §1 for the full source list with access dates.

### 1.4 Documents referenced by the brief that do not exist

| Referenced as | Status |
|---|---|
| `claude-code-brief-medicines-db.md` | renamed → `docs/brief-medicines-db.md` |
| `claude-code-brief-lab-catalogue.md` | renamed → `docs/brief-lab-catalogue.md` |
| `claude-code-brief-reception-agent.md` | renamed → `docs/brief-reception-agent.md` |
| `ghid-migrare-date.md` | **ABSENT** — cited as a live cross-reference at `docs/brief-medicines-db.md:259` and `docs/brief-lab-catalogue.md:179` |
| `analiza-elevenlabs-meddo.md` | **ABSENT** — cited at `docs/brief-reception-agent.md:5` and, more seriously, at `:63` as the authority for the Zero-Retention-Mode compliance invariant |
| business plan, marketing plan | declared external to the repo at `docs/VISION.md:7-9` (`~/Desktop/medical-platform/`) |
| financial model | no standalone file; referenced inline at `docs/technical-architecture-en.md:125` |

**Finding D-1.** Internal cross-references still use the pre-rename `claude-code-brief-*` filenames — e.g. `docs/cnas-esanatatea-mea-analysis-en.md:244`, `docs/patient-record-implementation-en.md:5`, `docs/brief-lab-catalogue.md:5,164`. Cosmetic, but it makes the corpus harder to navigate and produced two false "missing document" signals during this audit.

**Finding D-2 (material).** `analiza-elevenlabs-meddo.md` is the cited authority for invariant §2.6 of the reception brief — the rule that PHI on the voice path requires ElevenLabs Zero Retention Mode. The invariant is implemented (`src/lib/messaging/zrm.ts:1-31`, with `enable_logging: loggingEnabled()` sent on every call at `src/lib/messaging/tts.ts:43` and `src/lib/stt/scribe-batch.ts:131,207`) but the document establishing *why* and on what contractual basis is not in the repository. For a compliance control, the missing artefact is the audit trail.

---

## 2. Subsystem inventory and maturity

Ratings per the brief's scale. `PARTIAL` states precisely what is missing.

| # | Subsystem | Rating | Evidence and gap |
|---|---|---|---|
| 1 | **Auth & tenancy** | `COMPLETE` | Clerk Organizations = practice. Two-dimensional role model (`is_admin` × `clinical_role`) from migration `0019`, extended by `0050` (receptionist). Guards: `src/lib/auth/context.ts:50-108`, `capabilities.ts:1-27`, `platform-context.ts:30-84`, `requireTier.ts`. Edge gate `src/proxy.ts`. Covered by `tests/isolation/{tenant,session-context-2d,member-roles-migration}.test.ts`. |
| 2 | **Data-tier separation** | `COMPLETE` | Strongest subsystem in the codebase. Schema + role separation at `db/migrations/0001_schemas_and_roles.sql:97-102`; tier2 `ENABLE`+`FORCE` RLS with per-command policies (`0010_tier2_core.sql:215-362`); `SECURITY DEFINER` visibility helper `tier2.patient_visible()` (`0010:169-195`); import boundary enforced by ESLint from `TIER2_ALLOWLIST.md` (`eslint.config.mjs:10-54`); audit-before-PHI in `src/lib/db/session.ts`. CI runs isolation tests as a blocking gate. |
| 3 | **Appointments & calendar** | `COMPLETE` for single-writer | `tier1.appointments` (`0015_appointments.sql:21-46`), GiST double-booking exclusion (`:41-45`), slot engine `src/features/schedule/server/slots.ts`, three write engines in `appointments.ts`. **No second-writer affordances** — see §5. **`PARTIAL` on one promise:** the nightly `patient_ref` consistency check declared at `0015:8` does not exist (no such job among the 19 in `src/inngest/`). |
| 4 | **Reception agent (voice + WhatsApp)** | `COMPLETE` | One core, two channels (`src/features/reception/server/agent.ts:799-1004`; voice delegates at `voiceAgent.ts:162-166`). Stage→read-back→confirm→commit via `tier1.staged_action`. Deterministic triage (`triage.ts:34-51`). **Test coverage is compromised — see S-3.** |
| 5 | **Scribe pipeline** | `COMPLETE` | Capture → STT → redaction gate → schema-driven extraction → per-field review → immutable confirmed note. `src/inngest/process-visit-recording.ts:104-404`; the redact/extract/save step is deliberately atomic (`:258-262`). |
| 6 | **Form builder & templates** | `PARTIAL` | Builder, versioning and version pinning all work (`tier1.form_template_versions`, immutable once published, `src/lib/db/tier1/schema.ts:224-248`). Missing: safety-type enforcement in the shared renderer (S-2); platform→cabinet inheritance is a one-time copy, not the specified fork/lineage/merge model (§4, finding X-1). |
| 7 | **Controlled terminology** | `SPEC-ONLY` | `tier1.terminology`, `terminology_item`, `practice_terminology_item`, `terminology_uncoded` — specified in detail at `docs/patient-record-implementation-en.md:690-743` — **exist in none of the 58 migrations.** See §3. |
| 8 | **Patient record (cumulative)** | `SPEC-ONLY` | `patient_allergy`, `patient_history_item`, `patient_medication`, `patient_supplement`, `patient_insurance`, `visit_note_field`, `visit_vitals`, `visit_diagnosis`, `practice_patient` — none exist. See §3. |
| 9 | **Medicines subsystem** | `COMPLETE` | 12 tables (`0020`–`0028`), SCD2 versioning, per-practice formulary, RCP retrieval, anomaly queue. Well covered by 13 test files. |
| 10 | **Lab subsystem** | `COMPLETE` | Catalogue (`0029`), results (`0042`), documents (`0056`–`0058`), deterministic trigram matching with an ambiguity margin and free-text fallback (`src/features/lab/server/match.ts:41-44`). This is the model the other catalogues should follow. |
| 11 | **Prescriptions** | `PARTIAL` | Per-line confirmation enforced server-side (`review.ts:309-340`), immutable `tier2.prescriptions` with point-in-time price snapshot (`confirm.ts:300-322`). **Missing: allergies are not surfaced at prescribing** — see §4, finding X-2. Drug name may remain unbound free text (`MedicationLines.tsx:92-95`). |
| 12 | **Referrals & issued documents** | `PARTIAL` | `tier2.referral_letters` (`0040`) and PDF rendering exist. Of the eleven document types specified at `docs/patient-record-implementation-en.md:943-956`, most are absent, including all statutory CNAS forms (D1, D2, D6, D7, D9). No `document_template`, no `medical_certificate`, no series/numbering. |
| 13 | **Billing & state reporting** | `PARTIAL` | Stripe subscriptions and practice-private invoicing work (`0036`, `0043`, `0045`). **CNAS/SIUI reporting: `SPEC-ONLY`** — `docs/product-roadmap.md` TASK-068 open and blocked on the real import format. Two columns pre-declared and dead: `invoices.siui_status`, `siui_export_id` (`0036:23-25`). |
| 14 | **Notifications** | `COMPLETE` | Per-type routing, per-member channel prefs (`0054`), web-push (`0034`), header bell. |
| 15 | **Patient portal** | `PARTIAL` | Read-only curated view working (`src/features/portal/server/actions.ts`), own-data RLS (`0032`). Against `docs/patient-record-implementation-en.md:1076-1090`, **none of the nine patient *actions* exist** — no declarations, no consent management, no uploads, no contact edit. The portal displays; it does not collect. |
| 16 | **Platform admin surface** | `COMPLETE` | Nine sub-routes, capability-gated (`requirePlatformCap`), starter-template curation, client/user directories, campaigns, financial views. |
| 17 | **Doctor-facing assistant** | `COMPLETE` | 13 read tools identity-sanitised before reaching the model (`tools.read.ts:26-40,76-90`); 4 write tools that return proposals and write nothing (`tools.write.ts:12-16`); commit behind an explicit physician click re-validating server-side (`confirmActions.ts:72-146`). Ships dark pending DPIA counsel review. |
| — | **Kiosk / in-office device flow** | `SPEC-ONLY` | `kiosk_device`, `kiosk_session` — specified at `docs/patient-record-implementation-en.md:848-858`, absent from code. |
| — | **Patient onboarding & form assignment** | `SPEC-ONLY` | `patient_invitation`, `form_assignment`, the assignment engine (`:831-846`) — absent. Today, intake tokens are the only mechanism, and they cover one path only (§4, finding X-4). |
| — | **CNAS synchronisation** | `ABSENT` | Neither implemented nor scheduled. `docs/cnas-esanatatea-mea-analysis-en.md:245` proposes it as a standalone subsystem; no roadmap task exists. |

---

## 3. The central divergence: two competing plans

**Finding X-0 — the most consequential finding in this audit.**

This repository contains two build plans that do not reference each other:

| | `docs/product-roadmap.md` | `docs/patient-record-implementation-en.md` |
|---|---|---|
| Structure | 11 phases, ~120 numbered tasks | Phases A–L (`:1130-1165`) |
| Status | **115/120 complete** (`:6`) | **0 of 12 phases complete** |
| Scheduled? | yes — it *is* the schedule | **no** |
| Referenced by | the whole repo | one document: `docs/cnas-esanatatea-mea-analysis-en.md` |

**Evidence that the second plan was never scheduled.** Searching `docs/product-roadmap.md` for its defining vocabulary — `terminology`, `kiosk`, `allerg`, `form_assignment`, `invitation` — returns only two hits, both about *Clerk organisation invitations* for staff onboarding (`:141`, `:143`), unrelated to `patient_invitation`.

**Evidence that its schema does not exist.** Twenty-five tables specified in that document were checked against all 58 migrations:

```
terminology · terminology_item · practice_terminology_item · terminology_uncoded
patient_allergy · patient_history_item · patient_medication · patient_supplement
patient_insurance · patient_invitation · form_assignment · kiosk_session · kiosk_device
visit_note_field · visit_vitals · visit_diagnosis · investigation_order
medical_certificate · document_template · patient_document · practice_patient
legal_guardian · specialty · competence · prescription_line
```

**Twenty-four of twenty-five have zero occurrences in `db/migrations/`.** The twenty-fifth, `specialty`, matches only `tier1.medicine_specialty_hint` (`0023_formulary.sql:11`) — an unrelated table. They are equally absent from `src/`.

What exists instead is a leaner, coherent schema: 19 `tier2` tables and 43 `tier1` tables, built to the roadmap.

**Interpretation.** `patient-record-implementation-en.md` is not drifted documentation of built code. It is a 1,165-line *forward* specification for a patient-record subsystem that was designed, never scheduled, and never built. Both artefacts are internally honest; neither is wrong about itself. What is wrong is that nothing in the repository says which one governs.

**Which artefact should be corrected:** neither — but `patient-record-implementation-en.md` needs a status header stating that it is an unscheduled forward design, and `product-roadmap.md` needs to either absorb its phases or explicitly decline them. Until then, any reader — including the safety invariants in the audit brief itself, which are drawn largely from this document's §7 — will believe the system has capabilities it does not have. That is how S-1 and X-2 below stayed invisible.

---

## 4. Traceability

### 4.1 Documented but unimplemented

| Requirement | Source | Status |
|---|---|---|
| Controlled terminology, two labels per code | `patient-record-implementation-en.md:690-743` | `SPEC-ONLY` |
| Cumulative patient record (allergies, conditions, medication, supplements, history) | `:1135-1136` (Phase B) | `SPEC-ONLY` |
| Platform→practice fork with lineage and upstream merge | `:746-794` | **divergent — see X-1** |
| Onboarding, invitations, form-assignment engine | `:796-846` | `SPEC-ONLY` |
| Kiosk hand-over | `:848-858` | `SPEC-ONLY` |
| Patient portal declarations, consents, uploads | `:1076-1090` | `SPEC-ONLY` |
| Statutory CNAS documents D1/D2/D6/D7/D9 | `:943-956` | `SPEC-ONLY` |
| Minors / legal guardian | `:882` (rule 15) | `SPEC-ONLY` |
| SIUI reporting | `functional-spec-en.md:170-193`; roadmap TASK-068 | `SPEC-ONLY`, blocked externally |
| DES export mapping | `:1118-1123`, `:1165` (Phase L) | `SPEC-ONLY`, blocked externally |
| Dosage cross-check against the ANM nomenclature | `functional-spec-en.md:119` | `SPEC-ONLY` |
| CNAS synchronisation subsystem | `cnas-esanatatea-mea-analysis-en.md:245` | `ABSENT` |

### 4.2 Implemented but undocumented

| Capability | Code | Note |
|---|---|---|
| Cross-org patient portability | `0046_portability.sql`, `tier2.record_grants` | Documented in `docs/decisions/patient-portability.md`; absent from the functional spec. Ships dark behind `PORTABILITY_ENABLED`. |
| Platform HQ control plane (campaigns, prospects, demo bookings, financial) | `0044`, `0045`, `src/app/(platform)/platform/**` | Roadmap Phase 10 only; no functional spec. |
| Lab document upload + AI extraction to drafts | `0056`–`0058`, `src/lib/ai/prompts/lab-extraction.ts` | Newer than `brief-lab-catalogue.md`; the brief does not describe it. |
| Reception telephony provisioning + session log | `0051`, `src/features/reception/server/{provisioning,sessionLog}.ts` | Partly in `reception-agent-setup-and-test.md`. |
| Assistant wake-word (Porcupine) | `src/features/assistant/wake/**` | Built, unprovisioned. Vendor approved at `docs/decisions/assistant-phi-and-persona.md` §3. |
| Two-dimensional role model | `0019`, `src/lib/auth/capabilities.ts` | Documented only in `docs/superpowers/`, not in the functional spec or PRD. |

### 4.3 Divergent — code and documentation disagree

**X-1 · Platform→cabinet inheritance: snapshot copy vs. living fork.**

*Documentation* (`patient-record-implementation-en.md:761-792`) specifies `scope='platform'|'practice'`, `source_template_id`, `source_version`, a `template_lineage` row, `locked_field_keys`, an "add, never weaken" rule, `upstream_version_seen` notification, and two categories that merge automatically without asking — legally mandated consent text, and safety-type corrections.

*Code* implements a one-way copy. `createFromStarter` (`src/features/forms/server/actions.ts:382-414`) snapshots the schema into a new `tier1.form_templates` row tagged `source: 'starter_template'`. `tier1.form_templates` (`src/lib/db/tier1/schema.ts:191-222`) has **no parent id, no source version, no lineage column**. Platform edits reach nobody: `src/features/platform/server/formTemplates.ts:14-19` states the design plainly — *"Practices SNAPSHOT schemas on copy — editing a platform template never touches existing practice forms."*

**Which is correct?** For today's scale, the code. Snapshot-on-copy is simpler, has no merge-conflict surface, and cannot silently rewrite a practice's active form — a real safety property the spec also wants (`:792`). **But the code cannot satisfy one specific requirement the spec is right about:** there is no mechanism to push a legally mandated consent-text update to practices that have already forked. If a consent text becomes non-compliant, every practice must be contacted individually. That is a compliance exposure, not a feature gap.

**Recommendation:** correct the document to describe snapshot-on-copy as the intended v0 model, and raise the forced-update path as a separate, narrowly scoped work item — not the full lineage/merge system.

**X-2 · Allergies at prescribing: specified as a hard rule, implemented nowhere.**

*Documentation* is unusually emphatic. `patient-record-implementation-en.md:874` (rule 7), `:733` (§4.5) and `:1094` (§10.3) all state the same rule and give the same reason:

> *"A patient-declared allergy appears at every prescribing action, visibly marked as declared-and-unconfirmed. The confirmation gate governs what becomes record; it must never suppress a safety signal."*

`:1136` makes it a phase gate: *"active allergies surface at prescribing."*

*Code.* There is no allergies table, no allergy catalogue, and no code path from any allergy data to any prescribing surface. The only capture in the entire system is a free-text `textarea` in one starter template — `src/features/forms/starters/index.ts:47-52`, key `alergii`, question *"Aveți alergii cunoscute (medicamente, alimente)?"* — landing in `tier2.intake_responses.responses` jsonb. It carries **no `safetyType`**, while the adjacent `tratament_actual` question does (`:44`). Nothing in `src/components/features/scribe/MedicationLines.tsx`, `MedicineCombobox.tsx`, `src/features/scribe/server/review.ts` or `confirm.ts` reads it.

**Which is correct?** The documentation. This is a genuine safety gap, not spec drift.

Three distinct problems, in increasing severity:
1. It is a longitudinal patient fact stored per-appointment — there is no addressable "this patient's allergies", only scattered intake submissions.
2. It carries no safety marker, so nothing can find it programmatically.
3. **The un-reconstructable part is not the text — it is the identification.** Practices author their own templates; the starters are seeds. A practice that renames the key or writes its own intake form produces an allergy answer in an arbitrary jsonb key with nothing marking it clinically special.

`[INFERRED]` The most likely cause is X-0: the allergy rule lives in the unscheduled plan, so it was never turned into a task.

**X-3 · The scribe's extraction contract vs. the portal's declaration model.**

`patient-record-implementation-en.md:873` (rule 6) requires patient input to write rows with `source='patient_declared'` and `confirmed_at IS NULL`. The code achieves the *separation* differently but soundly: patient input lands in `tier2.intake_responses`, an append-only table (`0030_intake.sql:55` — "No UPDATE/DELETE policy: intake responses are append-only"), entirely distinct from `tier2.note_drafts` and `tier2.notes`. Intake is surfaced to the physician as reference context only (`src/features/scribe/server/capture.ts:433-438,495-515`) and never auto-populates the draft.

**Which is correct?** The code, on the substance — the declaration/record boundary is real and table-level. The document should be corrected to describe the implemented mechanism. The one part of the rule the code does *not* satisfy is the allergy exception (X-2).

**X-4 · Intake tokens reach only one booking path.**

`createIntakeToken` has exactly one caller — `sendBookingConfirmation` (`src/features/intake/server/tokens.ts` ← `src/features/reception/server/messages.ts:328`) — which itself has two callers, both inside the reception agent (`agent.ts:431,782`). Staff-booked (`src/features/schedule/server/actions.ts:57`) and assistant-booked (`src/features/assistant/server/confirmActions.ts:90`) appointments therefore **never receive an intake form**, and `pendingIntakeUrl` in the T-24 reminder (`src/inngest/send-reminders.ts:121-122`) can only ever be non-null for WhatsApp/voice bookings.

No document describes this restriction; `docs/functional-spec-en.md:80-86` describes pre-visit intake as unconditional. **The documentation is correct; the code has a gap.** Unrelated to CNAS.

**X-5 · Stale operational documentation.**

- `README.md` says "Phase 0 in progress"; `docs/product-roadmap.md:6` says 115/120. The README is wrong.
- `docs/product-roadmap.md:168,192` still instructs the reader to configure Deepgram (`DEEPGRAM_API_KEY`, `DEEPGRAM_API_URL` EU endpoint). Deepgram was fully replaced by ElevenLabs; a reader following TASK-035's deploy checklist would configure a vendor that is no longer wired. **Actively misleading.**
- `docs/functional-spec-en.md:69,135-142` still names Deepgram Flux, NVIDIA Parakeet and Whisper as the STT candidates.

---

## 5. Safety-invariant verification

Each invariant from the brief's §4.1, classified as **structural** (schema constraint, type brand, DB role, or test that would fail), **convention** (code discipline a future change could silently break), or **not enforced**.

| # | Invariant | Enforcement | Evidence |
|---|---|---|---|
| 1 | No AI content enters the record without explicit physician confirmation | **structural** | Confirm re-reads the draft under a row lock and re-runs `evaluateReviewGate()`, which blocks while any required field is unresolved or any medication line is pending: `src/features/scribe/server/confirm.ts:74-90,156-295`. Tests: `tests/isolation/scribe-confirm.test.ts`. |
| 2 | Per-line prescription confirmation; bulk structurally impossible | **structural** | Server rejects a field-level confirm *and* reject when medication lines exist: `review.ts:309-316`, `:332-340`. The only per-line mutator takes a single `lineIndex`: `:416-517`. No endpoint accepts an array. Client mirrors at `FieldReview.tsx:248-254` and `ReviewView.tsx:127-133`. |
| 3 | Diagnosis codes from a catalogue, never free text | **structural** | Every code re-validated against `tier1.icd10_codes` on write (`review.ts:545-556`) and on amendment (`confirm.ts:482-496`). The AI is structurally prevented from emitting codes — the sanitiser strips code tokens, leaving search terms only (`src/lib/ai/extraction/extract.ts:110-122`; tool schema at `promptBuilder.ts:19-26`). |
| 4 | **Allergies surfaced at prescribing, including unconfirmed** | **NOT ENFORCED** 🔴 | No allergies table, no catalogue, no code path. Only a free-text intake answer with no safety marker (`starters/index.ts:47-52`). **Finding X-2.** |
| 5 | PHI never reaches an external model outside the sanctioned path | **structural, doubly** | Two independent gates. (a) The redaction gate mints a `RedactedTranscript` branded by a module-private `Symbol`, so no caller outside the module can fabricate one (`src/lib/ai/redaction/gate.ts:25-48`); `extract.ts:214` asserts it. (b) `runClaude` independently whitelists provenance and `tier2_raw` is never whitelisted (`src/lib/ai/client.ts:39-48,90`). Only one file imports the Anthropic SDK. Tests: `tests/isolation/redaction-{gate,ner}.test.ts`, `tests/unit/redaction-*.test.ts`. **One sanctioned exception**, formally signed off: the assistant's authorised-physician path (`docs/decisions/assistant-phi-and-persona.md`, signed 2026-07-20), itself mitigated by identity-stripping before the model (`tools.read.ts:26-40,76-90`). |
| 6 | Tier separation holds at the database level | **structural** | Separate Postgres LOGIN roles with cross-schema REVOKEs (`0001_schemas_and_roles.sql:97-102`) — a tier1 worker touching tier2 fails on schema permission *before* RLS is consulted. Plus an ESLint import boundary (`eslint.config.mjs:10-54` ← `TIER2_ALLOWLIST.md`). Tests: `tests/isolation/{tier,tier2-core}.test.ts`, blocking in CI. |
| 7 | Per-tenant isolation cannot be widened by any prompt or parameter | **structural for tier2; convention for tier1** | tier2: `FORCE` RLS with fail-closed `NULLIF(current_setting(...,true),'')` session variables (`0010:215-362`). **tier1 has RLS but is not FORCE-scoped** — `0015_appointments.sql:9` states it outright: *"tier1 has no FORCE RLS, so every query MUST scope by practice_id in the application layer."* Every appointment query does (`appointments.ts:150,163,185,431-434,443-445,510-511,551-553,581-584,595-597`), but this is discipline, not enforcement. **A convention-only tenancy control is a finding** — see §6, H-2. |
| 8 | Emergency triage deterministic, never model-judged | **structural** | Pure normalised string matching, no model, no network, no regex from user input (`src/features/reception/triage.ts:34-51`). Runs before any LLM call on both channels (`whatsapp/route.ts:132-137`, `voiceAgent.ts:97-105`) and freezes the thread on match. Tests: `tests/unit/triage.test.ts`. |
| 9 | Template version pinning | **structural** | `tier1.form_template_versions` is append-only and immutable once published, enforced by a DB trigger (`src/lib/db/tier1/schema.ts:224-226`, FR-004). Visits pin `note_template_version_id` at capture start (`capture.ts:144-216`); intake tokens pin `template_version_id` (`0030_intake.sql:13`). Extraction always rebuilds its tool from the *pinned* version (`process-visit-recording.ts:307-316`). |
| 10 | No computed clinical interpretation | **structural where it matters; convention elsewhere** | Lab flags are never derived — the lab's own flag is displayed, and reference ranges live on the result row not the catalogue (`0042_lab_results.sql`, per `brief-lab-catalogue.md:35-48`). Matching is deterministic with an ambiguity margin, preferring a miss to a wrong link (`src/features/lab/server/match.ts:41-44`). **Convention-only elsewhere:** nothing structurally prevents a future form field or prompt from emitting a classification; `docs/patient-record-implementation-en.md:934` flags this risk for score fields, and `red_flag` — the one mechanism intended to carry escalation semantics — is inert (S-1). |
| 11 | Patient input creates declarations, never confirmed record | **structural** | `tier2.intake_responses` is append-only (`0030_intake.sql:55`), distinct from `note_drafts`/`notes`, surfaced to the physician as reference only and never auto-merged (`capture.ts:433-438,495-515`). The portal is read-only by construction (`src/features/portal/server/actions.ts:20`, `PortalRecord` has no write path). **Caveat:** the portal cannot violate this because it collects nothing at all — see §2 row 15. |

**Score: 8 structural, 1 mixed, 1 convention-only, 1 not enforced.**

---

## 6. Hardening findings

| ID | Finding | Severity |
|---|---|---|
| **H-1** | `red_flag` is inert while the builder promises escalation (S-1) | 🔴 safety |
| **H-2** | tier1 tenancy is convention-only. tier2 is protected by FORCE RLS; tier1 — which holds `appointments`, `invoices`, `intake_tokens`, `staged_action` — is not, and relies on every query remembering `practice_id`. `0015:9` acknowledges this. The repo already has the enforcement idiom for exactly this problem (the `TIER2_ALLOWLIST.md` ESLint rule); it is not applied to tier1 writes. | 🟠 |
| **H-3** | Safety types absent from the shared renderer (S-2) | 🔴 safety |
| **H-4** | Allergies not surfaced at prescribing (X-2) | 🔴 safety |
| **H-5** | Reception isolation test asserts a removed contract (S-3) | 🔴 test integrity |
| **H-6** | Intake tokens reach only reception bookings (X-4) | 🟠 |
| **H-7** | The `patient_ref` nightly consistency check promised at `0015:8` does not exist | 🟠 |
| **H-8** | `updated_at` on `tier1.appointments` is not a usable etag — the reminder cron stamps it (`send-reminders.ts:61-62,156-158`), as does `reconfirm.ts:107-108`. Any future optimistic-concurrency check built on it would be silently wrong. Worth a comment in the migration before someone tries. | 🟡 |
| **H-9** | `reconfirm.ts:107-121` performs a bulk `UPDATE ... SET status='confirmed'` outside the three-engine funnel — a real state transition with no audit trail. | 🟡 |
| **H-10** | A live-looking vendor credential (`DEEPGRAM_API_KEY`) sits in `.env.local:48` for a vendor no longer wired. Rotate and remove. | 🟠 security hygiene |
| **H-11** | `analiza-elevenlabs-meddo.md`, the cited authority for the ZRM compliance invariant, is absent from the repo (D-2). | 🟠 compliance evidence |
| **H-12** | Stale docs actively mislead: `README.md` status, roadmap Deepgram deploy steps (X-5). | 🟡 |

---

## 7. What could not be determined

- `[UNKNOWN]` Whether `tests/isolation/reception-agent.test.ts` currently passes, fails or is skipped. It needs a live database via `.env.local`; no tests were executed in this read-only audit. Memory notes suggest 3 reception isolation tests fail pre-existing.
- `[UNKNOWN]` Whether `members.clerkRole` is read anywhere for authorisation. It is written at `src/lib/auth/context.ts:51,87`; no authorisation read was found. It may be needed for Clerk reconciliation — confirm with the author before treating as dead.
- `[UNKNOWN]` Whether the medicine sync engine writes `price_producer`/`price_wholesale`/`notif_*` via object spread, which would defeat the reference search used in `dead-code-report.md` §4.
- `[UNKNOWN]` The current published version number and date of the CNAS interfacing specification. `portal.cnas.ro/cnas/pias/specificatii` returned HTTP 403 to automated fetch; the GitHub mirror's last content commit is 2026-04-01 (see `state-platform-alignment.md` §1).
- `[INFERRED]` That X-0 (the unscheduled plan) is the root cause of X-2, S-1 and the `SPEC-ONLY` ratings in §2. The correlation is exact — every unimplemented item traces to `patient-record-implementation-en.md` — but no document states the decision, so the causation is inference, not record.
