# Decision: Assistant PHI-to-LLM amendment + persona reversal (TASK-098 gate)

**Status: SIGNED OFF (founder, in-session, 2026-07-20) — with the ordering
condition that TASK-084 (DPIA + DPA register + retention/offboarding
runbooks) is pulled forward and completed BEFORE Phase 9 feature code.**

Phase 9 ("Ask NeuralMed", `docs/assistant-spec-en.md`) deliberately amends two
documented invariants. This document records what each amendment changes, the
legal/brand analysis, the safeguards that make it containable, the open items
only the founder (or counsel) can close, and the sign-off checklist that
unblocks the phase.

---

## 1. Amendment A — treating-physician PHI to the LLM, un-redacted

### What changes
Since TASK-022, `src/lib/ai/client.ts` refuses `source: "tier2_raw"`
unconditionally — no clinical text reaches an external LLM without the
redaction gate. The assistant cannot work that way: "summarize Ana Popescu's
last visit" is unanswerable with the name redacted. Phase 9 adds **one**
additional accepted provenance, `authorizedPhysicianContext`, produced only by
`assistantClinicalContext(physicianId, patientRef)` which (1) asserts the
caller is the treating physician (RLS + code re-check), (2) writes an
`audit.access_log` row per read, (3) returns raw tier2 for that one patient.
Every other tier2 path still throws; the TASK-022 hook is otherwise untouched.

### Legal analysis (framework — counsel must confirm)
- **Lawful basis:** GDPR Art. 9(2)(h) (provision of health care) combined with
  Art. 9(3) (processing by/under the responsibility of a professional subject
  to the obligation of professional secrecy — the treating physician). The
  physician is already entitled to read this record in the app; the amendment
  changes *where a copy transits* (Anthropic's API as processor), not *who
  accesses it*.
- **Romanian layer:** Law 190/2018 Art. 3 (health data processing safeguards)
  and Law 95/2006 professional-secrecy obligations. The practice is the
  controller; NeuralMed and Anthropic are processors/sub-processors — the
  practice-facing DPA must list Anthropic as a sub-processor **for this
  purpose**, not only for redacted-text processing.
- **What is genuinely new:** a *purpose/flow change*, not a new vendor.
  Anthropic already processes redacted clinical text (extraction) and
  patient-authored text (reception). The DPIA must be updated to cover
  un-redacted identified clinical data on the assistant path.
- **Required processor configuration (verify, not assume):** Anthropic
  zero-data-retention on the API org; EU processing posture documented;
  Deepgram EU endpoint + zero retention (already a deploy-checklist item from
  TASK-035) now also matters for *assistant voice queries that name patients*.

### Safeguards that make it containable (all already built or specced)
- Structural scoping: `tier2_worker` + per-physician RLS — the agent
  physically cannot read another physician's patients; no prompt widens it.
- Per-read audit rows (accountability trail per Art. 5(2)).
- Confirmation-card HITL for every action; no clinical writes at all.
- Clinical answers default to on-screen (spoken PHI is per-answer opt-in) —
  the shared-room disclosure mitigation.
- No PHI in Inngest events, Sentry, or PostHog (existing conventions).

### ⚠️ Dependency honesty
- The spec (§5) says Anthropic/Deepgram/ElevenLabs are "already in the DPA
  register (TASK-084)". **TASK-084 is Phase 7 work and Phase 7 was skipped —
  the DPA register and baseline DPIA do not exist yet.** Signing off Amendment
  A therefore means either (a) accepting that the DPIA/DPA-register update
  will be produced together with the baseline when Phase 7 runs, with the
  legal exposure that ordering implies, or (b) pulling TASK-084 forward before
  the assistant ships to a real practice. Building the code now and gating
  *production enablement* on the paperwork is a defensible middle path — but
  that is the founder's risk call, recorded below.
- TASK-029 (Romanian STT accuracy gate) is still founder-blocked; voice-mode
  quality claims wait on it (spec §7.3).

## 2. Amendment B — a named, personality-forward assistant

### What changes
`docs/product-vision.md` §Voice: "Never anthropomorphizes the AI … no human
veneer, zero AI hype." Phase 9 ships a nameable, voice-selectable,
personality-forward assistant (spec §3.5) — a deliberate reversal, for the
physician-facing surface only.

### What is kept (non-negotiable in the spec, and cheap insurance)
- The assistant **always self-identifies as automated**.
- Patient-facing surfaces are unaffected — the anti-anthropomorphization rule
  stays in force everywhere a patient can see ("NeuralMed drafted", the
  reception transparency line, drafted messages marked automated).
- Not clinical decision support; the CDS line (`functional-spec §10.1`) holds.

### Brand decision to record
The reversal is scoped: *physician-chosen persona in a physician-only tool*.
The rationale: the physician is a professional user opting into a persona
they configure themselves — not a patient being warmed up by a fake human.
The risk: brand dilution if screenshots of "Siri-like" branding leak into
marketing. Mitigation: persona never appears in patient-facing copy or
marketing material; the default (unconfigured) assistant stays plain.

## 3. Picovoice Porcupine (net-new vendor, TASK-106)

On-device WASM wake-word — **audio does not leave the device pre-wake**, so
Picovoice processes no PHI and no audio server-side. It still enters the
vendor/DPA review: a client-side SDK with a license key, added to the (future)
DPA register with the note "no personal data processed server-side;
license-telemetry only". Continuous listening additionally requires the
permanent visible indicator and Scribe auto-suspend (spec §3.4) — both are
implementation requirements, not options.

## 4. Rollout condition recorded with the decision

Regardless of sign-off below, the PHI path ships **dark**: the
`authorizedPhysicianContext` flag and the assistant surface are built and
tested, but assistant access for real practices is enabled only after the
DPIA/DPA-register work (TASK-084 or its pulled-forward equivalent) is done.
Dev/test data is unaffected.

## 5. Sign-off checklist (founder)

- [x] **A1 — PHI-to-LLM amendment approved**: build the
      `authorizedPhysicianContext` path as specced (§1).
- [x] **A2 — DPIA/DPA ordering decided**: ☑ **pull TASK-084 forward** —
      completed before any Phase 9 feature code (founder's chosen option).
- [x] **A3 — counsel review**: accepted as a PRODUCTION-ENABLEMENT
      condition — the Art. 9(2)(h)+(3) / Law 190/2018 analysis and the DPIA
      draft go to qualified counsel before real-practice enablement; the
      DPIA (docs/compliance/dpia.md) is explicitly a draft, not legal advice.
- [x] **B1 — persona reversal approved** for the physician-facing surface
      only, self-identification retained, patient-facing rule unchanged.
- [x] **C1 — Picovoice accepted** as a net-new client-side vendor, with its
      DPA-register entry (docs/compliance/dpa-register.md).

Signed off by: **founder (recorded in-session instruction)**  Date: **2026-07-20**

> TASK-098 is complete. Per A2, TASK-084's four compliance documents are
> delivered alongside this decision; TASK-099+ may begin.
