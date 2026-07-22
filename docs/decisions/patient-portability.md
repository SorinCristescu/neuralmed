# Decision doc — Cross-org patient portability (Initiative B / TASK-117)

> **Status: implemented DARK; founder-signed for build (2026-07-22, recorded
> in-session scoping decision: "include full implementation"); counsel
> review is a PRODUCTION-ENABLEMENT CONDITION** — the same posture as the
> Phase 9 PHI path (TASK-098). The feature stays behind
> `PORTABILITY_ENABLED` (default off) for every real practice until §6 is
> complete.

## 1. What changes

Today every clinical record is practice-siloed: `tier2` RLS scopes by
`practice_id`, and a patient seen at two NeuralMed practices exists as two
unrelated `tier2.patients` rows. Initiative B introduces:

1. **One patient identity across practices** — `tier1.user_accounts` (the
   non-medical account layer) gains `tier1.user_account_links`: one account
   ↔ many `(practice, patient_ref)` pairs. Linking is **patient-initiated**
   (portal session) and verified against the clinical record *inside
   tier2* (CNP comparison happens in a tier2 transaction; **the CNP never
   lands in tier1**).
2. **Consent-scoped record sharing** — `tier2.record_grants`: the patient
   (portal context) grants practice B access to their history at practice
   A. **v1 shares visit SUMMARIES only** (the plain-language,
   physician-approved FR-024 artifacts) — never raw notes, transcripts,
   prescriptions or audio. Revocation is immediate (RLS re-evaluates per
   query).
3. **Surfaces** — portal: a cross-practice timeline of the patient's own
   records; practice app: an "Istoric extern (cu consimțământ)" panel
   showing granted foreign summaries.

## 2. The legal shape (for counsel)

- **Roles shift.** Within one practice, the practice is controller and
  NeuralMed processor (current DPA). Cross-practice sharing makes practice
  A a **disclosing controller** and practice B a **receiving controller**,
  with the patient's explicit consent (Art. 9(2)(a)) as the basis for the
  disclosure — NOT Art. 9(2)(h) (B has no prior treatment relationship to
  the disclosed record). NeuralMed remains processor for both and gains a
  narrowly-defined conduit function. **Counsel must confirm** this
  controller-to-controller framing and whether the practice-facing DPA
  needs a data-sharing annex.
- **Art. 20 portability** is the patient-facing story (their data moves
  with them), but the *legal* mechanism of the practice-B read is consent
  under Art. 6(1)(a)+9(2)(a) — recorded, granular (per receiving
  practice), revocable, logged.
- **Law 95/2006 retention** is untouched: nothing is moved or deleted at
  practice A; B receives read access to summaries, A's record remains A's.
- **DPIA amendment required** (`docs/compliance/dpia.md`): new processing
  purpose (cross-controller disclosure), new risk rows (mis-linking
  identities; over-broad grants; revocation latency), and the mitigation
  design in §3–4 below.

## 3. Identity linking — mis-link is the catastrophic risk

Design chosen (defense in depth):

1. The patient signs into the portal (Clerk magic link — possession of the
   email already used by practice A's record).
2. Linking a SECOND practice requires the patient to enter the **CNP**; the
   check runs INSIDE a tier2 patient-context transaction comparing against
   the target practice's patient row; tier1 stores only the resulting link
   row (account ↔ patient_ref), never the CNP.
3. A failed CNP check is rate-limited (3 attempts/day/account) and logged.
4. Links are severable by the patient at any time; severing cascades to
   revoking that pair's grants.

## 4. Sharing — the RLS design (what counsel sees enforced)

- `tier2.record_grants(patient_id, grantor_practice_id, grantee_practice_id,
  scope='summaries', revoked_at)`; INSERT only from the **patient context**
  (the portal identity), never by any practice.
- A new RLS policy on `tier2.visit_summaries` allows the **grantee
  practice context** to SELECT rows of the grantor practice ONLY where a
  live (unrevoked) grant exists for that exact (patient, grantor, grantee)
  triple.
- Every cross-org read is **audited with both practice ids** (grantor in
  the row, grantee as the acting practice) — the patient can see who read
  what (portal, later iteration).
- Revocation = `revoked_at` stamp; the policy re-evaluates on every query —
  no caches, no propagation delay.

## 5. Explicitly out of v1

Raw-note sharing · prescription/audio sharing · practice-initiated link
requests · bulk import of foreign records into B's chart (B *views*, never
copies) · any AI over foreign summaries (the assistant's tools do NOT see
granted content — its `authorizedPhysicianContext` covers OWN patients
only).

## 6. Enablement checklist (production stays dark until complete)

- [ ] Counsel confirms the controller-to-controller framing + consent basis (§2)
- [ ] DPIA amended with the new purpose + risk rows; residuals accepted
- [ ] Practice-facing DPA data-sharing annex drafted (if counsel requires)
- [ ] Portal consent copy (RO) reviewed by counsel (granular, revocable, named recipient)
- [ ] Isolation proofs re-run and attached: no-grant → zero rows; revocation immediate; audit carries both practice ids
- [ ] Founder flips `PORTABILITY_ENABLED` per environment; date recorded here: ____________
