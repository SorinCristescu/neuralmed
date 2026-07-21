# Runbook: GDPR data-subject requests vs Law 95/2006 (TASK-084)

> The tension this runbook resolves: a patient's GDPR rights (access,
> rectification, erasure, portability) meet the Romanian obligation to
> RETAIN the medical record (Law 95/2006 + record-keeping norms). The
> controller is the PRACTICE — NeuralMed executes on the practice's
> documented instruction, never on a request received directly, except to
> forward it to the practice within 72h.

## Intake
1. Request arrives (to the practice, or to NeuralMed → forward to the
   practice's admin, logged). Identity of the requester is verified by the
   PRACTICE (they know their patient); NeuralMed never adjudicates identity.
2. The practice instructs NeuralMed in writing (support channel) which
   right to execute. Clock: GDPR Art. 12 — one month, extensible.

## Per right

- **Access / portability (Art. 15/20):** produce the patient-scoped export —
  same shape as the offboarding package but filtered to one patient (tier2
  rows by patient_id, tier1 appointments by patient_ref, their audit slice).
  The Phase 4 portal already gives self-serve access to visits, summaries,
  prescriptions, consents; the export covers the rest.
- **Rectification (Art. 16):** demographic fields (name, phone, email) —
  normal edit, audited. CLINICAL content is never silently rewritten:
  corrections to a confirmed note happen as an AMENDMENT row
  (tier2.note_amendments, supersedes pointer — migration 0013's immutability
  trigger blocks UPDATE/DELETE by design). The original stays, per record-
  integrity law.
- **Erasure (Art. 17) — the conflict case:**
  1. Erasure does NOT override Law 95/2006 retention: Art. 17(3)(b)/(c)
     (legal obligation; health purposes under Art. 9(2)(h)/(3)) generally
     defeats erasure of the MEDICAL RECORD during the retention period.
     The practice decides, with counsel, per request.
  2. What CAN be erased on request without touching the record: marketing/
     contact consent, portal account linkage (patients.clerk_user_id),
     conversation threads that are not part of the medical record (practice
     judgment), push subscriptions.
  3. If the practice instructs full erasure (e.g., retention expired, or
     record never constituted): it is a **manual, audited, break-glass
     procedure** — there is deliberately NO in-app hard-delete (tier2
     patients has no DELETE policy; migration 0010). Executed by a NeuralMed
     admin directly against the DB, logged (who/when/instruction reference),
     cascade order documented in the offboarding runbook step 5.
- **Restriction / objection (Art. 18/21):** flag the patient row (practice
  operational decision — stop reminders/follow-ups by revoking contact
  consent) while the legal question is resolved.

## Record-keeping
Every executed request gets a dated entry (request ref, right, instruction,
executor, outcome) in the practice's compliance file. The audit log holds the
technical trail.

## Founder sign-off checklist
- [x] One-patient export tooling exists: `scripts/export-patient-record.mts`
      (patient-scoped mirror of the offboarding package incl. audit slice +
      phone-matched conversation threads; self-auditing `patient.export` row).
      Dev-DB dry run 2026-07-22. Repeat once on staging and re-date here.
- [ ] Break-glass erasure procedure rehearsed on staging (dated).
- [ ] Practice-facing template letters (access/erasure responses, RO)
      prepared with counsel.
