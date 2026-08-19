# Executive summary

**Audit date:** 30 July 2026 · **Method:** read-only, no code modified · **Full evidence:** `audit-findings.md`, `state-platform-alignment.md`, `dead-code-report.md`, `component-reuse-map.md`, `implementation-plan.md`

---

## The five findings that most affect the release

### 1. There are two build plans, and only one was ever scheduled 🔴

`docs/product-roadmap.md` records 115 of 120 tasks complete. `docs/patient-record-implementation-en.md` — 1,165 lines, the most detailed specification in the repository — defines Phases A–L of which **zero** were built. **Twenty-four of the twenty-five tables it specifies do not exist in any of the 58 migrations** (`terminology_item`, `patient_allergy`, `form_assignment`, `kiosk_session`, `patient_invitation`, `visit_vitals`, …). Its defining vocabulary appears nowhere in the roadmap. It is referenced by exactly one other document.

Neither artefact is dishonest about itself. What is missing is any statement of which one governs — and that omission is the **root cause of findings 2 and 3**, both of which are rules that were written, believed, and never turned into work.

### 2. The form builder promises a safety escalation that does not exist 🔴

The builder tells the authoring physician, in Romanian: *"Any positive value automatically creates an escalation to the physician"* (`src/components/features/form-builder/Canvas.tsx:35`). **No such escalation exists anywhere.** All eleven occurrences of `red_flag` in `src/` are declarations, labels or AI prompt hints — no notification, no task, no server check. A shipped starter template uses it (`src/features/forms/starters/cardiology.ts:89`).

This is worse than a missing feature. It is a UI making a safety claim the runtime does not honour, which displaces the manual process a physician would otherwise keep. **The fix is a one-line copy deletion**, not an implementation.

### 3. Allergies are not surfaced at prescribing 🔴

The specification is emphatic and states its own reason: *"The confirmation gate governs what becomes record; it must never suppress a safety signal"* (`docs/patient-record-implementation-en.md:874`, repeated at `:733` and `:1094`, made a phase gate at `:1136`).

In code there is no allergies table, no catalogue, and no path from any allergy data to any prescribing surface. The only capture is a free-text box in one starter template (`src/features/forms/starters/index.ts:47-52`) landing in JSON, carrying **no safety marker** — while the adjacent medication question does.

The unrecoverable part is not the text. It is the *identification*: practices author their own templates, so a renamed field key leaves the answer in an arbitrary JSON slot with nothing marking it clinically special.

### 4. Safety types protect one surface, and the shared renderer is not it 🔴

The brief asks whether safety behaviour attaches to the field *type* — so it cannot be lost by reuse. **It does not.** `src/components/features/form-renderer/FieldInput.tsx` never reads `safetyType`; verified, zero occurrences. The same `safetyType: "medication"` field is a hard-gated per-line confirmation flow in the scribe review pane and **a plain text box in the patient pre-visit intake**, which is the unauthenticated-token surface where it matters most.

Say the counterpart as loudly: where safety *was* built, it is genuinely structural and cannot be bypassed by a crafted request — per-line confirmation, catalogue-only ICD-10 with server revalidation, drug names re-canonicalised from the database, and a PHI redaction gate guarded by two independent mechanisms. **The defect is not weak enforcement. It is enforcement built into a surface rather than into the type.**

### 5. A blocking isolation test asserts a contract that was deliberately removed 🔴

`tests/isolation/reception-agent.test.ts` scripts the model to call `book` and `cancel`. Neither tool exists; the dispatcher has no such case. The live design is stage → read-back → explicit patient confirmation → `commit_action`, which replaced the one-shot contract *because it let the model report success without committing*.

The file contains the cross-tenant "victim booking" assertion (`:348-375`) — an FR-032 guarantee CI treats as blocking. **A test that reports safety it is not checking is worse than no test**, because it is counted as coverage exactly where coverage is load-bearing. Rewrite it; do not delete it.

---

## And one finding that is good news

**No CNAS integration work can start, and almost none of it should be pre-built.**

The specification repository's last content commit is **1 April 2026** — four months before the mandatory date — and contains nothing about the new PIAS, e-Sănătatea Mea, or appointments. Eleven basic questions are unanswerable today (transport, identity key, whether a machine interface exists at all).

Meanwhile the architecture is already in good shape for it: the three appointment write engines are called from exactly three policy layers, which **is** the abstraction seam — no new seam is needed. Everything else (`origin`, `external_id`, sync columns) is an additive migration. The repository already ran this experiment: `invoices.siui_status` and `siui_export_id` were added in anticipation in migration `0036` and have been referenced by nothing but their own declarations for over a year.

---

## v0 scope — decided 30 July 2026

> **Decision D-1 was taken by the product owner after this audit: `docs/patient-record-implementation-en.md` governs, in full, as v0 scope — including Phases C and D.** The audit recommended the narrower split below; the recommendation was not accepted. `implementation-plan.md` plans the decision that was made. This section records what was recommended and what changed.

**What the audit recommended.** v0 has shipped; nine items block release, three of them near-free:

| Item | Cost |
|---|---|
| Remove the `red_flag` escalation promise | one line of copy |
| Add `"allergy"` to `SAFETY_TYPES` | one array element |
| Decide in writing: no auto-created patients from external feeds | zero code |
| Rotate the stale Deepgram API key sitting in `.env.local:48` | minutes |
| DPIA counsel review · restore drill | process gates, already documented |
| **Surface allergies at prescribing** | real work |
| **Rewrite the reception-agent isolation test** | real work |
| Intake tokens on every booking path | fails the strict test; take it early anyway |

**What the decision changes.** v0 becomes an eleven-package programme (`implementation-plan.md` §4): controlled terminology, a safety-type registry, the cumulative patient record, a storage migration of the shipped scribe and prescription subsystems, specialty templates, documents, platform forking, onboarding, portal declarations and kiosk. The four items above marked *near-free* survive as immediate stop-gaps (W0); the rest are absorbed into the packages.

**The two things worth knowing about that trade.** It moves the patient portal's genuinely defensible work — declarations, consents, uploads — from v3 into v0, which is well-timed against the state platform (see below). And it puts the eight structurally-enforced safety invariants through a storage migration, which is the programme's principal risk and is managed in `implementation-plan.md` §3 and §6.

---

## The decisions

### D-1 · Does `patient-record-implementation-en.md` govern? — **DECIDED: yes, in full**

It is a 1,165-line design for a patient-record subsystem that was never scheduled. The audit's recommendation was to extract the safety rules and defer the subsystem, principally because its Phases C and D replace the storage model that every safety invariant currently sits on. **The owner decided to adopt it whole.** The current state — two live plans, neither marked — was the one genuinely unacceptable option, and this closes it.

### D-2 · What does a safety-typed field mean on a patient-facing surface? — **RESOLVED by D-1**

The audit could not answer this. The specification does, at `docs/patient-record-implementation-en.md:419-436`, in a sentence that is exactly the fix for finding 4:

> *"The safety behaviour travels with the type — a practice cannot build an unsafe form."*

It defines twelve field types and binds behaviour to each: `allergy` writes to `patient_allergy`; `medication` binds to the catalogue with per-line confirmation; `vitals_*` checks plausibility bounds on entry; `red_flag` triggers escalation routing. So finding 2 inverts too — the item stops being *"delete the escalation promise"* and becomes *"implement it"* (W7), with the copy still coming down in the interim (W0).

### D-3 · Integration, or workflow? — **still open**

With no specification and a mandatory date in roughly two months, the most likely first-phase reality is that providers satisfy the obligation through the portal's **own web UI** — no machine interface at all. If so, the practice's problem is not synchronisation. It is a receptionist keeping two calendars in step by hand, which is precisely the chaos this product exists to eliminate.

Build the double-entry reconciliation workflow now as a hedge (deliverable without any specification), or wait for the specification and build the real integration? **My recommendation is the hedge** — it is the only CNAS work that can start today, it is useful even if the specification arrives on time, and it degrades gracefully if the date slips again, which this programme's history suggests it may.
