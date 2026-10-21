# DPIA — NeuralMed (draft for counsel review; TASK-084)

> **Draft, not legal advice.** Prepared per GDPR Art. 35 and ANSPDCP Decision
> 174/2018 (which mandates a DPIA for, i.a., large-scale processing of
> special-category data and processing using new technologies — both apply).
> The founder reviews this with qualified Romanian counsel; production
> enablement of the ⚠️ Phase 9 assistant path is conditioned on that review
> (`docs/decisions/assistant-phi-and-persona.md` §4/A3).

## 1. Processing description

NeuralMed is a multi-tenant SaaS for Romanian medical practices: AI scribe
(consultation audio → structured note), WhatsApp/voice reception with
booking, pre-visit intake, follow-ups, patient portal, invoicing. The
practice is the controller; NeuralMed processes on its behalf; sub-processors
per `dpa-register.md`.

**Data categories:** patient identity (name, phone, email, CNP when CNAS
requires), health data (consultation audio, transcripts, structured notes,
prescriptions, intake answers, follow-up responses, summaries), staff
identity, practice business data.

**Data subjects:** patients of each practice; practice staff.

## 2. Necessity & proportionality

- Purpose: documentation of the medical act and practice operations the
  physician already performs — the system automates form-filling around an
  unchanged clinical workflow. Lawful basis: Art. 9(2)(h) + Art. 9(3)
  (professional secrecy), with Law 190/2018 Art. 3 safeguards; Law 95/2006
  governs the record itself.
- Minimization by architecture, not policy:
  - **Two-tier split** — tier1 (non-PHI operational) vs tier2 (PHI) in
    separate schemas with separate Postgres roles; `tier1_worker` has zero
    grants on tier2 (migration 0001). Most features run tier1-only.
  - **Redaction gate** — clinical text reaches the LLM only after PHI
    redaction (`ai/client.ts` refuses raw tier2 unconditionally), except the
    two documented amendments below.
  - **IDs-only conventions** — job events, analytics, and error tracking
    carry identifiers, never content.
  - **Patient-authored exception** — reception messages are sent by the
    patient to a disclosed bot (transparency line precedes any model turn).
  - ⚠️ **Phase 9 amendment** — treating-physician-own-patient clinical
    context goes to the LLM un-redacted on ONE audited path
    (`authorizedPhysicianContext`), justified by Art. 9(3) scope (the
    physician already holds this data under professional secrecy; the
    amendment changes transit, not access). Decision + conditions recorded
    in `docs/decisions/assistant-phi-and-persona.md`.

## 3. Risks & mitigations

| Risk | Mitigation (built) | Residual |
|---|---|---|
| Cross-tenant / cross-physician access | RLS ENABLE+FORCE on every tier2 table; role-shaped policies (clinical rows physician-scoped, "not even the owner-admin"); isolation test suite is CI-blocking | Low — structural |
| PHI to a processor without safeguards | Redaction gate; zero-retention configs (Anthropic, ElevenLabs ZRM); EU processing; DPA register | Medium until zero-retention verified on live accounts (register checklist) |
| Un-audited PHI access | Audit-first fail-closed write-through (`audit.access_log` before any PHI tx); INSERT-only audit role | Low |
| AI output entering the record unreviewed | "No AI output saved without an explicit physician click" — per-field confirmation, per-line prescription confirmation, ICD-10 from nomenclature only | Low — HITL invariant |
| Patient unaware of automation | Deterministic transparency line before any model turn; automated-drafted marking on outbound content | Low |
| Emergency mishandled by a bot | Deterministic keyword triage on EVERY inbound (text or voice) → templated 112 redirect + staff alert + frozen thread; classifier "uncertainty escalates, never auto-logs" | Medium — keyword lists need clinical review per practice |
| Spoken PHI disclosure in shared rooms (Phase 9 voice) | Clinical answers default on-screen; spoken PHI per-answer opt-in; wake-word on-device; visible listening indicator; Scribe auto-suspend | Medium — validate in a real clinic (spec §7.4) |
| Breach of the primary store | Supabase EU, TLS, role separation, RLS as second wall; audio in storage buckets with signed URLs | Standard SaaS posture; restore drill = TASK-085 |
| Unlawful retention / erasure conflicts | Erasure-vs-Law-95/2006 runbook (`docs/runbooks/gdpr-requests.md`); no in-app hard-delete of medical records | Low, procedural |

## 4. DPIA triggers under Decision 174/2018 (why this DPIA exists)

Large-scale special-category data (health), systematic monitoring elements
(appointment/communication history), new technologies (LLM processing, STT,
wake-word), vulnerable data subjects (patients). Consultation with ANSPDCP is
NOT anticipated if the mitigations hold; counsel to confirm.

## 5. Founder sign-off checklist

- [ ] §1–2 accurately describe production (re-check after each phase merge).
- [ ] Residual-risk acceptances (the three "Medium" rows) explicitly accepted
      or scheduled for mitigation.
- [ ] Reviewed with qualified Romanian counsel (date/name recorded here).
- [ ] ⚠️ Phase 9 path remains DARK for real practices until this checklist
      is complete.
