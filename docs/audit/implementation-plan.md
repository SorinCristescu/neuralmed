# Implementation plan — v0 = the full patient-record specification

> **Scope decision, taken 30 July 2026 by the product owner (audit decision D-1):**
> `docs/patient-record-implementation-en.md` **governs, in full, as v0 scope** — including Phases C and D, which replace the storage model of the shipped scribe and prescription subsystems.
>
> The audit recommended the narrower split and the recommendation was not accepted. That is recorded here, once, and the rest of this document plans the decision that was made rather than re-arguing it. The risks that motivated the recommendation are stated in §6 because they need managing, not because the decision is open.
>
> **Consequence:** this is a product re-scope, not a hardening pass. The previous v0.x/v1/v2/v3 framing is superseded. What remains outside v0 is listed in §7.

---

## 1. What this decision resolves for free

Two open questions from the audit close immediately, and one gets a better answer than the audit could give.

**Audit decision D-2 is now answered by the specification itself.** The audit asked what a safety-typed field should mean on a patient-facing surface and said a human had to decide. `docs/patient-record-implementation-en.md:419-436` (§3.5) answers it directly, and with a sentence that is exactly the fix for audit finding S-2:

> **"The safety behaviour travels with the type — a practice cannot build an unsafe form."**

The spec defines twelve field types against the shipped nine, and binds behaviour to each: `allergy` writes to `patient_allergy` with safety-critical rendering; `medication` binds to the catalogue with per-line confirmation enforced; `lab_test` binds to the lab catalogue; `vitals_*` writes to `visit_vitals` with plausibility bounds checked on entry; `red_flag` triggers escalation routing; `icd10` is autocomplete-only.

So **`component-reuse-map.md` R-1 (a safety-type registry in `FieldInput`) is no longer a post-v0 refactor — it is v0 architecture**, and the spec specifies its contents.

**Audit finding S-1 inverts.** The v0.x item was *"delete the `red_flag` escalation promise, because the runtime does not keep it."* Under this decision the correct item becomes *"implement the escalation the builder already promises"* (`:433`). The promise stops being false by being made true. **Until it is true, the copy at `src/components/features/form-builder/Canvas.tsx:35` must still come down** — see W0 below.

**Audit finding X-2 is absorbed.** Allergies at prescribing stops being a narrow patch and becomes `tier2.patient_allergy` + the `allergen` terminology list, as specified (`:226-245`, `:692`).

---

## 2. Reconciliation — specification against shipped schema

The backbone of the plan. Every table in the specification, mapped to what exists.

### 2.1 Additive — no collision (19 tables)

| Spec table | Shipped | Note |
|---|---|---|
| `tier1.specialty` (`:83`) | — | only `medicine_specialty_hint` exists, unrelated |
| `tier1.competence` (`:98`) | — | |
| `tier1.document_template` (`:123`) | — | |
| `tier1.terminology` + `terminology_item` + `practice_terminology_item` + `terminology_uncoded` (`:521-581`) | — | 4 tables, 8 seed lists |
| `tier1.template_lineage` (`:601`) | — | |
| `tier1.kiosk_device` (`:657`) | — | |
| `tier2.patient_insurance` (`:190`) | — | |
| `tier2.patient_allergy` (`:226`) | — | ⚠️ safety-critical |
| `tier2.patient_history_item` (`:248`) | — | |
| `tier2.patient_medication` (`:268`) | — | |
| `tier2.patient_supplement` (`:287`) | — | `tier1.supplements` is the catalogue, not the patient row |
| `tier2.visit_vitals` (`:344`) | — | |
| `tier2.investigation_order` (`:403`) | — | |
| `tier2.medical_certificate` (`:485`) | — | |
| `tier2.patient_proposed_update` (`:504`) | — | `intake_responses` is a different model; see §2.3 |
| `tier2.patient_invitation` (`:615`) | `tier1.intake_tokens` is narrower | |
| `tier2.form_assignment` (`:634`) | — | |
| `tier2.kiosk_session` (`:667`) | — | |
| `tier2.patient_document` (`:440`) | `tier2.lab_documents` is a narrow case | generalise, then fold labs in |

### 2.2 Exists, needs additive columns (6)

| Spec | Shipped | What to add |
|---|---|---|
| `tier1.form_template` (`:105`, `:588`) | `tier1.form_templates` + `form_template_versions` | `scope`, `source_template_id`, `source_version`, `locked_field_keys`, `specialty_code`, `physician_id`. **Keep the shipped two-table versioning** — it is stronger than the spec's single `version` column, being append-only and trigger-immutable (`src/lib/db/tier1/schema.ts:224-226`). |
| `tier1.visit_type` (`:137`) | `tier1.visit_types` | `specialty_code`, `cnas_service_code`, `default_note_template_id`, `default_previsit_template_id` |
| `tier2.patient` (`:154`) | `tier2.patients` | `id_doc_type/number`, `citizenship`, address parts, `legal_guardian`, `deceased_date`. Name split already done (migration `0053`). |
| `tier2.patient_consent` (`:205`) | `tier2.consents` | `legal_basis`, `document_version`, `evidence_path`, `channel`, `collected_by` |
| `tier2.visit` (`:301`) | `tier2.visits` | `specialty_code`, `setting`, `reason_category`, `recording_consent_shown` |
| `tier2.referral` (`:458`) | `tier2.referral_letters` | `is_cnas_form`, `cnas_series/number`, `document_template_id`, `valid_until`, `question_asked` |

### 2.3 Genuine conflicts — four, and they are the plan's centre of gravity

**C-1 · `visit_note_field` vs jsonb note fields.** Spec `:325-341` wants one row per field with `confirmed` per row. Shipped stores `note_drafts.fields` jsonb (`tier2/schema.ts:188`), `notes.fields` jsonb (`:252`), `note_amendments.fields` jsonb (`:349`).

**C-2 · `visit_diagnosis` vs `icd10_codes text[]`.** Spec `:359-368` wants rows with `rank` and `certainty`. Shipped stores a flat array (`tier2/schema.ts:253`, `:350`).

**C-3 · `prescription_line` vs `prescriptions.lines` jsonb.** Spec `:381-400` wants rows with `confirmed` per row, `line_no`, and price snapshot columns. Shipped stores a jsonb array (`tier2/schema.ts:321`).

**C-4 · `practice_patient` vs computed visibility.** Spec `:178-187` gives the patient an explicit per-practice membership row. Shipped deliberately has **no** practice column on the patient; visibility is computed by the `SECURITY DEFINER` function `tier2.patient_visible()` (`db/migrations/0010_tier2_core.sql:169-195`) as *registered-here OR linked-by-visit OR linked-by-consent*, and RLS policies call it.

C-4 is the one to be most careful with. `patient_visible()` is load-bearing for tenant isolation on every tier2 PHI table, and `tests/isolation/{tenant,tier2-core}.test.ts` gate CI on it. Adding `practice_patient` as a *materialisation* that the function also consults is safe; **replacing** the function with a membership check is not, because it silently narrows visibility for patients linked only by visit or consent. Plan it as additive: add the table, keep the function, extend the function to consult the table, and only then consider whether the other two branches can retire.

---

## 3. The storage change — strategy

> **Confirmed by the product owner, 30 July 2026: there are no live practices and no real patient data in production.**
>
> This removes the migration problem entirely. C-1, C-2 and C-3 are **not** migrations — there is no confirmed medical record to preserve, no historical jsonb to shred, no read adapter, no cutover window, no backfill. They are ordinary schema changes: add the new tables, move the code, **drop the jsonb columns outright.**
>
> The forward-cutover strategy previously planned here is withdrawn as unnecessary. Risks R1 and R2 are correspondingly downgraded in §6.

**What still holds, and must not be lost in the simplification.** Two of the three original constraints were about *migrating data*; they lapse. The third was about *code*, and it stands unchanged:

**Every safety invariant currently sits on the jsonb model.** Per-line medication confirmation (`src/features/scribe/server/review.ts:309-340`), ICD-10 revalidation (`:545-556`), the confirm gate (`src/features/scribe/server/confirm.ts:74-90`), the extraction sanitiser (`src/lib/ai/extraction/extract.ts:110-140`), and the shared `review-gate.ts` all read and write `fields` / `lines`. Reshaping the storage still moves every one of them, and an empty database proves nothing about whether they survived.

**The single rule therefore survives intact:** no storage change lands before the invariant that guards it has a passing test against the *new* shape. The eight structurally-enforced invariants (`audit-findings.md` §5) are the product's core claim. Having no data to lose makes the change cheap; it does not make it safe.

**Two design properties must be built in from the start**, because there is no history to grandfather and therefore no second chance to establish them:

- **Template version pinning** (spec rule 9, `:876`) — a note written under template v3 renders under v3 forever. The shipped system already does this (`src/features/scribe/server/capture.ts:144-216`); carry it into `visit_note_field`.
- **Append-only confirmed records** — `tier2.notes` / `prescriptions` / `note_amendments` are immutable by design (`db/migrations/0013_notes_prescriptions.sql`) under Law 95/2006 retention. The row-based replacements inherit that requirement.

**One thing gets *more* urgent, not less.** The restore drill (`docs/runbooks/restore-drill.md`) and the DPIA counsel review stop being migration prerequisites and become **first-PHI prerequisites** — the runbook's own wording is that it must be proven *before the first pilot practice stores PHI*. With no data today, the window to prove them is now, cheaply, on an empty database.

---

## 4. Work packages

Dependency-ordered. Each states blocking status *within v0* (all of v0 blocks release by the owner's decision; this column marks what gates what), surfaces, type, and exit criterion.

### W0 · Immediate safety stop-gaps

Do these first regardless of everything below. They are hours, not weeks, and they close live exposure while the programme runs.

| Item | Action | Exit criterion |
|---|---|---|
| `red_flag` false promise | Remove the escalation claim (`Canvas.tsx:35`) and the option (`PropertyPanel.tsx:28`) **until W7 implements it** | no shipped UI claims an escalation that does not exist |
| Stale credential | Rotate `DEEPGRAM_API_KEY`, delete `.env.local:48` | key revoked at vendor |
| Compromised test | Rewrite `tests/isolation/reception-agent.test.ts` against `stage_booking`/`commit_action` | cross-tenant assertion passes against the live tool set |
| DPIA + restore drill | Close the two process gates | signed off per their own checklists |

*Rationale for keeping the `red_flag` removal even though W7 implements it: the programme below is long, and a false safety promise should not stay live for its duration.*

### W1 · Foundations — terminology and specialty catalogue

- **Builds:** `tier1.specialty`, `tier1.competence`, the four terminology tables, the 8 seed lists (`:692-699`), the two-label model (`:701-714`), allergen hierarchy (`:716-718`), the uncoded escape hatch (`:720-727`).
- **Gates:** everything clinical. Nothing downstream can be coded until the vocabulary exists.
- **Surfaces:** platform (authoring), cabinet, portal
- **Exit criterion** (spec Phase G, `:1150-1151`): the same code renders as `label_patient` in the portal and `label_clinical` in the app; search finds an item by a lay synonym; an uncoded entry is marked and logged, never auto-mapped.

#### W1 content strategy — decided 30 July 2026: **derive now, license in parallel**

The tables are specified; the *entries* are not, and they are the critical path. Two tracks, chosen together by the product owner:

**Track A — derive from assets already in the database.** Turns most of W1 from authoring into an import job:

| List | Derived from | Already available |
|---|---|---|
| `allergen` | DCI + ATC class from the ANMDMR medicines catalogue | **32,029 medicines with ATC codes**, `tier1.medicines` (migrations `0020`–`0028`) |
| `condition` | ICD-10 nomenclature | `tier1.icd10_codes` — **but see the open input in §9** |
| `family_condition` | ICD-10 subset (cardiovascular, oncological, metabolic, neurological, psychiatric — `:696`) | same |
| `procedure` | CNAS codes where reimbursed | partial; `[UNKNOWN]` source for the rest |
| `allergy_reaction` · `risk_factor` · `immunisation` | hand-authored — small, ~8 / ~15 / ~25 entries (RO national schedule) | — |
| `specialty` | spec §9 (`:1044-1065`) | listed, but needs `cnas_code` and the §9 verification warning cleared |

**What derivation does *not* give you:** `label_patient`. A plain-language label for every entry has to be written by a human either way — ATC gives "J01C", not *"Penicilină (și antibiotice înrudite)"*. This is the residual authoring cost and it should be scoped explicitly rather than discovered during W1.

**Track B — license a clinical terminology** (SNOMED CT or a Romanian equivalent) for quality and DES/EHDS defensibility, pursued in parallel on a procurement timeline rather than blocking W1.

**The design consequence, and it is good news:** the specification's own schema already accommodates this exactly. `terminology_item.code` is *"stable, never reused"* and internal (`:535`), while `icd10_code`, `atc_code` and `cim_code` are separate **binding** columns (`:540-542`). So a later licensed vocabulary is an additive `snomed_code` column plus a mapping pass — **it does not reshape the patient record, and no clinical row needs rewriting.** Build Track A against the internal codes and the licensing decision stays reversible.

**Requirement this adds to W1:** treat every external code as a binding, never as the primary key. A record row must reference `terminology_item.code`, not an ICD-10 or ATC string. This is the one thing that, done wrong, would make Track B a rewrite instead of an addition.

### W2 · Safety-type registry — behaviour attached to the type

- **Builds:** the twelve field types of `:419-436` as a registry consulted by `FieldInput`, so any renderer inherits the behaviour. Consolidates the guards duplicated three times each (`component-reuse-map.md` R-2) into the `review-gate.ts` pattern first, then builds the registry on that single source of truth.
- **Why it is second:** it is the structural fix for audit finding S-2, and every later package renders fields. Building it after the record tables would mean retrofitting safety into six surfaces instead of one.
- **Depends on:** W1 (`allergy`, `lab_test` types bind to terminology/catalogues)
- **Surfaces:** all four
- **Exit criterion:** a `safetyType: "medication"` field renders with per-line confirmation *wherever* `FormRenderer` is used, including patient intake; `grep -n safetyType src/components/features/form-renderer/FieldInput.tsx` is non-empty; a test asserts a safety-typed field cannot render as plain text on any surface.

### W3 · Patient core and cumulative record — Phases A + B

- **Builds:** `patient` extensions, `practice_patient` (additively, per C-4), `patient_insurance`, `patient_consent` extensions, and the four cumulative tables: `patient_allergy`, `patient_history_item`, `patient_medication`, `patient_supplement`. Core forms C1–C9, C11.
- **Carries the audit's headline safety fix.** `patient_allergy` (`:226-245`) with `confirmed_by` gating activation, plus the deliberate exception at `:733`: a declared allergy is surfaced at prescribing **while still unconfirmed**, marked as such.
- **Depends on:** W1, W2
- **Exit criterion** (spec Phase B, `:1136`): active allergies surface at prescribing; nothing is active without physician confirmation; supplements cannot reach a prescription field; an unconfirmed patient-declared allergy still appears at every prescribing action, visibly marked.
- **C-4 discipline:** `tier2.patient_visible()` keeps working unchanged; `practice_patient` is added and the function extended to consult it. Isolation tests must pass before and after, unmodified.

### W4 · Encounter storage — Phase C ⚠️ code risk, no data risk

- **Builds:** `visit` extensions, `visit_note_field`, `visit_vitals`, `visit_diagnosis`. **Drop the jsonb columns** — no data to preserve (§3).
- **Touches:** `review.ts`, `confirm.ts`, `review-gate.ts`, `extract.ts`, `capture.ts`, `process-visit-recording.ts`, and the review UI (`FieldReview`, `ReviewView`, `Icd10Combobox`, `MedicationLines`).
- **Depends on:** W1, W2, W3
- **Risk profile after the empty-database confirmation:** the *data* risk is gone; the *code* risk is unchanged. This package still relocates every safety invariant in the product, and an empty database will not reveal a broken guard. Treat the test suite, not the data, as the thing under threat.
- **Exit criterion** (spec Phase C, `:1139`): a note written under template v3 still renders under v3 after v4 activates; unconfirmed fields are invisible to history, reports, billing and the assistant; ICD-10 cannot be free text. **Plus, added by this plan:** every invariant in `audit-findings.md` §5 has a passing test against the new row shape *before* the jsonb columns are dropped.

### W5 · Prescriptions — Phase D ⚠️ code risk, no data risk

- **Builds:** `prescription` extensions (`kind`, `cnas_series/number`), `prescription_line` with per-row `confirmed`, `investigation_order`. Drop `prescriptions.lines`.
- **Depends on:** W4 (shares the review/confirm path)
- **Exit criterion** (spec Phase D, `:1142`): per-line confirmation enforced and bulk confirm structurally impossible **at the row level**; price/sublist snapshots resolve at issue date. The existing server guards (`review.ts:309-340`) must be **re-expressed against rows and re-tested, not merely ported** — this is the single most important line in the package, because a per-row `confirmed` column makes bulk confirmation *easier* to write accidentally than the current jsonb guard does.

### W6 · Specialty templates — Phase E

- **Builds:** the generic clinical spine plus the 10 priority specialty templates (`:915-932`), specialty catalogue seeded from `:1044-1065`.
- **Depends on:** W1, W2, W4
- **Exit criterion** (`:1145`): a practice can adopt, edit and version a specialty template; the scribe extraction prompt is generated from the active schema.
- **Note:** the shipped extraction already rebuilds its tool from the pinned schema per call (`src/lib/ai/extraction/promptBuilder.ts:90-127`) — this gate is already half-met.

### W7 · Documents, referrals, certificates — Phase F

- **Builds:** `document_template`, `referral` extensions, `medical_certificate`, `patient_document` (generalising `lab_documents`), the rendering pipeline, the D1–D11 catalogue (`:943-956`), placeholders (`:966-974`). **Implements `red_flag` escalation routing** (`:433`), restoring the promise W0 removed.
- **Depends on:** W1, W4, W5
- **Exit criterion** (`:1148`): referrals generate only from confirmed visits; required fields validated before issuing; statutory layouts unaltered; issued PDFs land in `patient_document`.
- **Carries the `[UNKNOWN]`** from `state-platform-alignment.md` §3.5: statutory series/numbering allocation under the new PIAS is unpublished. Build the free-form documents (D3, D4, D5, D8, D10, D11) and defer the statutory ones (D1, D2, D6, D7, D9) rather than guessing a numbering scheme.

### W8 · Platform library and practice forking — Phase H

- **Builds:** `scope`, `source_template_id`, `source_version`, `locked_field_keys`, `template_lineage`, adoption, upstream notification, and the two automatic merges (`:788-790`) — legally mandated consent text, and safety-type corrections.
- **Resolves audit finding X-1.** Note it *replaces* the shipped snapshot-on-copy model (`src/features/forms/server/actions.ts:382-414`), which currently has the property that platform edits can never disturb a practice's active form. Preserve that property for everything except the two mandated categories.
- **Depends on:** W1, W2, W6
- **Exit criterion** (`:1154`): a fork can add a field but cannot remove a locked one, downgrade a safety type, or restyle a statutory form; a mandated consent update merges automatically, everything else asks.

### W9 · Onboarding and form assignment — Phase I

- **Builds:** `patient_invitation`, `form_assignment`, the assignment engine (`:831-846`), WhatsApp + email invitation delivery, front-desk readiness view.
- **Absorbs audit finding X-4** — the assignment engine runs on appointment creation regardless of booking channel, which fixes the staff/assistant intake gap by construction.
- **Depends on:** W1, W3, W6
- **Exit criterion** (`:1157`): a new-patient booking produces the full assignment set and an invitation on both channels; a returning patient with current consents receives only the visit intake; a revoked consent assigns nothing and flags the practice; tokens are single-use and expiring.

### W10 · Patient portal — Phase J

- **Builds:** the curated view (`:1071-1074`), the nine patient actions (`:1076-1090`), declarations via controlled lists, `patient_proposed_update`, uploads, consent management.
- **Depends on:** W1, W2, W3, W9
- **Exit criterion** (`:1160`): declarations land as `patient_declared` and unconfirmed; a declared allergy is visible at prescribing while unconfirmed; no portal input reaches a clinical field without confirmation; per-practice isolation holds.
- **Strategic note:** `state-platform-alignment.md` §3.2 argues this is what stays uniquely valuable once the state provides the national record view. Under this decision that work is now in v0 rather than v3 — which is the single best consequence of the re-scope.

### W11 · Kiosk — Phase K

- **Builds:** `kiosk_device`, `kiosk_session`, hand-over flow, timeout, auto-lock.
- **Depends on:** W2, W9, W10
- **Exit criterion** (`:1163`): a session exposes only that patient's pending assignments; timeout ends it; no patient data remains on the device; staff-assisted completion is recorded and blocked for consent forms.
- **Already half-solved structurally:** the shared `FormRenderer` serves this without change (`component-reuse-map.md` §4.2); the gaps are multi-step paging and idle reset, both additive props.

---

## 5. Sequencing

```
W0  safety stop-gaps          ─── do now, in parallel with everything
     │
W1  terminology + specialty   ─── gates all clinical work
     │
W2  safety-type registry      ─── gates every rendering surface
     │
W3  patient core + cumulative ─── carries the allergy fix
     │
W4  encounter migration ⚠️     ─── highest risk; invariants re-proven first
     │
W5  prescription migration ⚠️
     ├────────────┬───────────┐
W6 templates   W7 documents  W8 forking
     │
W9  onboarding + assignment
     │
W10 portal
     │
W11 kiosk
```

W6, W7 and W8 can run concurrently once W5 lands. Everything before W5 is a hard chain.

**What the empty database changes about this shape.** W4 and W5 were previously the programme's slowest link — a cutover, a read adapter and a dual-model to carry forward. They are now ordinary schema work, and the critical path moves decisively to **W1**, whose cost is *content* rather than code. Plan accordingly: the derivation jobs and the plain-language labelling in W1 should start before, not after, the engineering on W2.

---

## 6. Risks — stated for management, not for re-litigation

| # | Risk | Mitigation in this plan |
|---|---|---|
| **R1** | **W4/W5 degrade a working safety invariant.** Eight invariants are enforced structurally; all sit on the jsonb model and all move. **Still the programme's principal risk** — the empty database removes the data exposure, not the code exposure, and an empty database cannot fail a test that a full one would. | §3's rule: no storage change lands before its guarding invariant has a passing test against the new shape. W2 consolidates the triplicated guards *before* W4 moves them. |
| ~~**R2**~~ | ~~The confirmed medical record is edited.~~ **Withdrawn** — no live practices, no confirmed records, nothing to preserve (§3). | — |
| **R2′** | **The append-only and version-pinning properties are not rebuilt.** With no history to grandfather, there is no second chance to establish them — they either go in at W4 or they are absent. | Named as explicit design properties in §3; carried into the W4 exit criterion. |
| **R3** | **C-4 narrows tenant visibility.** Replacing `patient_visible()` with a membership check silently drops patients linked only by visit or consent. | `practice_patient` added additively; the function kept and extended; isolation tests must pass unmodified before and after. |
| **R4** | **W8 removes a safety property.** Snapshot-on-copy currently makes it *impossible* for a platform edit to disturb a practice's active form. | Preserve that for everything except the two mandated auto-merge categories (`:788-790`). |
| **R5** | **Long programme, live safety gaps.** Allergies-at-prescribing now lands in W3 rather than as a quick patch. **Downgraded** — with no patients, no one is currently prescribing without allergy data. It becomes a launch gate rather than a live exposure. | W0 runs immediately regardless. W3 must complete before the first practice onboards. |
| **R6** | **W7 statutory numbering is unknowable.** | Build free-form documents; defer D1/D2/D6/D7/D9 until the PIAS specification publishes. |
| **R7** | **CNAS Q4 2026 obligation lands mid-programme.** | Unchanged by this decision — see §7. The `V1-0` written constraint still costs zero and should be taken now. |
| **R8** | **Terminology entries bind to external codes as identity**, making the Track B licensing decision a rewrite instead of an addition. | W1 requirement: clinical rows reference `terminology_item.code` (internal, stable); ICD-10/ATC/CIM/SNOMED are binding columns only. The spec's schema already enforces this shape (`:535-542`). |
| **R9** | **`label_patient` authoring is discovered late.** Derivation supplies codes and clinical labels; it cannot supply plain-language patient labels. | Scope the plain-language pass explicitly as W1 content work, sized per list, before W1 starts. |

---

## 7. Outside v0

Not displaced by the decision, because the decision concerns one document.

**CNAS state integration** — unchanged from the audit. No specification exists (`state-platform-alignment.md` §1.1: last content commit 2026-04-01, nothing on the new PIAS or appointments). Still true:

- **Take the one zero-cost decision now:** inbound external appointments must never auto-create `tier2.patients` rows. This is the audit's only strictly irreversible item — a lawful basis for processing health data cannot be established retroactively, and `resolvePatient` (`src/features/schedule/server/appointments.ts:379-403`) creates a tier2 stub as a booking side effect. **W3 makes this more urgent, not less**, because it multiplies the tables an external feed could populate.
- **The double-entry reconciliation workflow** remains the only CNAS work deliverable without a specification, and remains recommended.
- Adapter, additive sync columns, origin-awareness for readers: unchanged, still post-specification.

**SIUI reporting and DES export** — still externally blocked. Note that W1 and W3 substantially *improve* the DES position: coded allergies, conditions and procedures are exactly what `:1121` requires and what the audit found missing.

**Dead-code removals** — `dead-code-report.md` §2, unaffected. One reversible commit each, after the programme settles.

**Reuse refactors** — R-1 is absorbed into W2. R-2 becomes a W2 prerequisite. R-3/R-4/R-5 (`usePagedSearch`, `useCatalogueSearch`, `EmptyState`) remain post-v0 tidiness, with the note that R-4 incidentally fixes a real defect: `MedicineCombobox` lost keyboard navigation to copy drift, on the safety-typed path.

---

## 8. Readiness — what is needed before each package can start

The architecture is fully specified. The gaps are **content and undefined behaviour**, not design. Nothing here blocks W0.

### 8.1 Can start immediately

| Package | Why it is unblocked |
|---|---|
| **W0** | Fully specified. Hours of work. |
| **W1 tables** | The four terminology tables, `specialty` and `competence` are given as SQL (`:521-581`, `:83-102`). |
| **W2** | The twelve field types and their bound behaviours are given (`:419-436`). |

### 8.2 Open inputs — needed before the package they gate

| # | Input | Gates | Status |
|---|---|---|---|
| **I-1** | **Plain-language `label_patient` for every terminology entry.** Derivation gives codes and clinical labels; it cannot give *"Penicilină (și antibiotice înrudite)"*. | W1 | **needs an owner and a size estimate** |
| **I-2** | **Is the full ICD-10 RO nomenclature actually loaded?** `db/seeds/icd10-starter.csv` is **40 rows**; `scripts/import-icd10.mjs` exists but the loaded state is unverified. `condition` and `family_condition` derive from it. | W1 | `[UNKNOWN]` — check `SELECT count(*) FROM tier1.icd10_codes` |
| **I-3** | **`cnas_code` per specialty.** Required by the schema (`:91`); not supplied by the spec. | W1 | missing |
| **I-4** | **Specialty catalogue legal verification.** `:1042` warns the §9 list *"reflects the established structure, not a legally certified extract"* and must be verified against current Ministry of Health nomenclature before go-live. | W1 (go-live) | not done |
| **I-5** | **The four §0 assumptions.** The specification opens with *"Assumptions taken (change these if wrong)"* (`:9-17`) and no one has confirmed them. | all | **not confirmed** |
| **I-6** | **Three missing consent texts.** `src/features/forms/starters/consents-ro.ts` ships contact, health-data and audio-recording. The spec wants six `consent_type` values (`:209`): `informed_treatment`, `communication`, `research` are absent. `informed_treatment` is per-procedure legal text requiring counsel. Note the shipped `tier2.consents` also carries only three kinds (FR-007) and needs widening. | W3 | 3 of 6 |
| **I-7** | **Vitals plausibility bounds.** `:432` requires them; none are given. Needs clinical input. | W4 | missing |
| **I-8** | **`red_flag` escalation routing.** `:433` says "escalation routing" and points at the HITL matrix (🟡 = conditional escalation). To whom, on what channel, with what SLA? Undefined — **W7 cannot be built from the spec as written.** | W7 | **undefined** |
| **I-9** | **Nine of ten specialty templates.** Only `cardiology.ts` ships. §8.3 (`:915-932`) gives clinical *blocks*, not field definitions. Needs a clinician per specialty. | W6 | 1 of 10 |
| **I-10** | **Document bodies D1–D11.** `:966-974` gives placeholders, not text. Statutory forms additionally need real CNAS layouts — already deferred in W7 (R6). | W7 | missing |
| **I-11** | **Track B terminology licence.** Procurement timeline for SNOMED CT or a Romanian equivalent. Runs in parallel; does not block W1. | — | in progress |

**Two of these deserve attention before anything starts.** **I-5**, because the specification itself asks for confirmation and four unexamined assumptions underpin the whole programme. And **I-8**, because it is the only input where the specification names a behaviour it never defines — W7 will stall on it, and it is the same escalation whose *promise* W0 is removing.

---

## 9. Exit criteria for v0

v0 is complete when all twelve of the specification's own phase gates pass (`:1132-1165`), **plus** three added by this audit because the specification could not anticipate them:

1. Every invariant in `audit-findings.md` §5 has a passing test **against the post-migration shape** — the eight currently structural, plus allergies-at-prescribing, which becomes structural for the first time.
2. A confirmed note written before the W4 cutover renders identically after it.
3. No UI claims a safety behaviour the runtime does not implement — the check that `red_flag` failed (`audit-findings.md` S-1), applied across all twelve field types of `:419-436`.
