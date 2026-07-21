# Runbook: practice offboarding — export first, never delete first (TASK-084)

> PRD §10: "cancellation never deletes data — offboarding exports the
> practice's records first." GDPR portability and Law 95/2006 retention are
> the PRACTICE's obligations; NeuralMed's job is to hand the records over
> completely and verifiably before anything is decommissioned.

## Order of operations (never reordered)

1. **Freeze, don't delete.** On cancellation the practice drops to read-only
   grace (billing_status 'grace' — AI off, data + exports up). Nothing is
   removed at this step, ever.
2. **Export package.** Assemble per practice:
   - tier1: appointments, visit types, invoices, form templates+versions
     (JSON/CSV);
   - tier2 (under an audited context): patients, visits, notes +
     amendments, prescriptions, intake responses, summaries, follow-ups,
     conversations (JSON), consultation audio (storage bucket copy);
   - audit: the practice's `audit.access_log` slice (their accountability
     record).
3. **Verify + hand over.** Checksums on the archive; delivery to the
   practice's registered admin over an authenticated channel; written
   confirmation of receipt. Record date + checksum here per offboarding.
4. **Retention clock.** The practice now holds the record (Law 95/2006
   retention is theirs). NeuralMed retains the frozen copy for a contractual
   grace window (default 90 days) in case the export is contested, then
   proceeds to deletion — a scheduled, logged, admin-executed procedure, not
   an in-app button.
5. **Deletion.** Cascade practice delete (tier1 FK cascades; tier2 rows by
   practice scope; storage bucket prefix; Clerk org). The audit slice is
   retained per the audit-retention policy even after content deletion.

## Non-negotiables
- No deletion before the export is confirmed received (step 3).
- Erasure requests from PATIENTS during/after offboarding follow
  `docs/runbooks/gdpr-requests.md`, not this runbook.
- Every step is executed by an admin with the action logged (who/when/what).

## Founder sign-off checklist
- [x] Export script/tooling exists: `scripts/export-practice-offboarding.mts`
      (JSON package + SHA-256 manifest + self-auditing `practice.export` row;
      audio bucket copy listed as a manifest step). Dev-DB dry run 2026-07-22
      (20 sections, checksummed). Repeat once on staging when it exists and
      re-date here.
- [ ] Grace-window length confirmed in the practice contract (default 90d).
- [ ] Delivery channel + receipt confirmation template prepared.
