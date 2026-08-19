# State-platform alignment — CNAS "e-Sănătatea Mea" / new PIAS

> **Research date:** 30 July 2026. All sources accessed on that date unless stated otherwise.
> **Reliability discipline:** every source below is labelled **[SPEC]** (published technical specification), **[LAW]** (legislation or official act), **[OFFICIAL]** (institutional communication), or **[PRESS]** (journalism reporting statements). These carry very different weight and are not mixed in the conclusions.

---

## 1. What is actually published — the central finding

**There is no published technical specification for the new PIAS, for "e-Sănătatea Mea", or for the appointment module.** Everything CNAS publishes for software producers today describes the **current** platform: SIUI + SIPE + CEAS.

### 1.1 The specification repository — measured, not assumed

`https://github.com/portal-pias/specificatii` — **[SPEC]**, accessed 30 July 2026 via the GitHub REST API.

| Field | Value |
|---|---|
| Repository created | 2021-10-22 |
| Last push | **2026-04-01** |
| Description | *"Specificaţii de intefaţare cu CNAS - PIAS"* |
| Total commits | 10 |

Full commit history:

```
2026-04-01  modificari legislative 2026
2024-07-08  modificari legislative 2024 - erata
2024-06-27  versiune actualizata - modificari legislative 2024
2023-10-02  modificari legislative sept-2023
2023-06-29  modificari legislative 2023
2023-05-19  modificari legislative 2023
2022-11-29  versiune actualizata nov-2022
2022-09-28  versiune actualizata 2022
2021-10-27  versiune actualizata 2021
2021-10-22  Initial commit
```

**Read this carefully.** The repository has been touched **once in 2026**, on 1 April — four months after the legislated obligation was known and five months before the announced patient launch — and that commit is titled *"legislative changes 2026"*, the same annual-maintenance pattern as every prior commit. Content is Anexa 001–017 and 101–102: web services, pharmacy, hospitals, national programmes, family medicine, clinics, paraclinical, dentistry, medical leave, recovery, devices, home care, ambulances, dialysis, electronic prescription, CID derivation, eCard SDK.

**Nothing about the new PIAS. Nothing about e-Sănătatea Mea. Nothing about appointments.**

This confirms `docs/cnas-esanatatea-mea-analysis-en.md:109` and upgrades it from a caution to a measured fact with a date attached.

### 1.2 The portal

`https://portal.cnas.ro/cnas/pias/specificatii` — **[SPEC]** — returned **HTTP 403 Forbidden** to automated retrieval on 30 July 2026. `[UNKNOWN — needs verification]` the currently published version string and its date. `docs/cnas-esanatatea-mea-analysis-en.md:107` records **v3.7.32 — 07.04.2026**, which is consistent with the GitHub push of 2026-04-01 and is the best available figure. A human browser visit is needed to confirm; the 403 is almost certainly bot filtering rather than removal, since the page is indexed and linked.

### 1.3 Timeline — separating law from press

| Date | Event | Label |
|---|---|---|
| 23 July 2026 | Law no. 157/2026 becomes applicable | **[LAW]** |
| H2 2026 | CNAS obliged to make the "e-Sănătatea Mea" portal available to insured persons | **[LAW]** |
| 1 September 2026 | Platform available to patients | **[OFFICIAL]** — CNAS announcement, 30 July 2026 |
| **October 2026** | Appointment module goes live and becomes mandatory | **[PRESS]** — multiple outlets, July 2026, consistently narrowing "Q4" to October |
| Q4 2026 | Mandatory use of the appointment portal by all CNAS-contracted providers | **[LAW]** |
| March 2029 | EHDS cross-border prescription/record horizon | **[OFFICIAL]** |

**The one refinement this audit adds to the existing analysis:** press reporting in July 2026 consistently says **October**, not a vague "Q4". If accurate, the window is ~2 months narrower than `docs/cnas-esanatatea-mea-analysis-en.md:19` implies. Treat as **[PRESS]** — it is a journalist's rendering of a CNAS statement, not a published date in the law.

### 1.4 The tension that should drive planning

Two facts sit uncomfortably together:

1. Providers are legally obliged to use a national appointment portal from Q4 2026 — **[LAW]**.
2. No interfacing specification for that portal exists, and the specification repository shows no sign of preparing one — **[SPEC]**, measured above.

`[INFERRED]` Three readings are possible, and the plan should survive all three:

- **(a) The obligation is satisfied by the portal's own web UI**, with providers logging in manually and no machine interface at all — at least initially. This is the reading most consistent with a phased rollout starting with laboratories (`docs/cnas-esanatatea-mea-analysis-en.md:96`) and with there being no spec four months out.
- **(b) A specification lands late**, leaving weeks rather than months to implement.
- **(c) The date slips**, consistent with the project's documented history of slippage (`:301-306`).

Reading (a) deserves more weight than the existing analysis gives it, and it has a sharp consequence: **the near-term product problem may not be API synchronisation at all, but double-entry** — a receptionist keeping the state portal and NeuralMed in step by hand. That is a workflow problem with a workflow answer, available long before any specification.

### 1.5 Sources

**Technical [SPEC]** — all accessed 30 July 2026
- https://github.com/portal-pias/specificatii — commit history measured above
- https://portal.cnas.ro/cnas/pias/specificatii — HTTP 403 to automated fetch
- https://portal.cnas.ro/cnas/pias/nomenclatoare · /versiuni · /aplicatii · /ecard.sdk — not retrieved; same host
- Test environments: https://testsiui.siui.ro · https://testsipe.siui.ro · `tcp://testumceas.siui.ro:443`
- Production: https://www.siui.ro · https://sipe.siui.ro · `tcp://umceas.siui.ro:443`

**Legislation [LAW]**
- Law no. 157/2026 — https://www.avocatnet.ro/act-normativ-LEGE-nr-157-2026_12543.html
- NRRP Component 7, Investment I3.1 — Ministry of Health

**Official [OFFICIAL]**
- CNAS PIAS replacement announcement, 15.10.2025 — https://cnas.ro/2025/10/15/comunicat-platforma-pias-va-fi-inlocuita-cu-un-sistem-informatic-modern-sigur-si-accesibil/

**Press [PRESS]** — accessed 30 July 2026, October date corroborated across outlets
- https://www.digi24.ro/digieconomic/digital/pacientii-vor-putea-folosi-de-la-1-septembrie-platforma-e-sanatatea-mea-cnas-va-functiona-ca-un-portofel-digital-de-sanatate-112425
- https://www.go4it.ro/content/business/e-sanatateamea-noul-sistem-national-de-programare-la-medic-din-octombrie-19279667
- https://business24.ro/tehnologie/programari-e-medic-sistem-online-1661573
- https://www.b1tv.ro/eveniment/schimbare-majora-pentru-pacienti-din-octombrie-programarile-la-medic-intra-pe-platforma-nationala-e-sanatateamea-1711675.html
- https://www.desteptarea.ro/asiguratii-vor-avea-acces-la-dosarul-medical-si-programari-online-noua-platforma-e-sanatatea-mea-devine-disponibila-din-a-doua-jumatate-a-anului/

`docs/cnas-esanatatea-mea-analysis-en.md` §9 carries a fuller press chronology; it was not re-verified link by link and remains the reference for that material.

---

## 2. What is not yet knowable

State this plainly to anyone planning against it. None of the following can be answered today, and no amount of design effort substitutes for the missing document:

| Unknown | Why it matters |
|---|---|
| Transport and message format of the appointment API — REST/JSON, SOAP/XSD, or none | Determines whether an adapter is days or weeks of work |
| Whether a machine interface exists at all in the first phase | Reading (a) above. If not, the answer is a workflow, not an integration |
| Slot-publication model — do providers push availability, or does the portal pull? | Changes the direction of the seam entirely |
| Slot granularity and whether the portal carries its own duration | Decides whether `visit_types.duration_min` can remain authoritative |
| Patient identity key — CNP, CID, or a portal-internal id | Decides whether inbound appointments can be matched locally at all |
| Whether the portal reserves a slot before notifying the provider | Determines whether a hold/lease concept is needed |
| Conflict-resolution and authority rules | Who wins when both sides changed |
| Whether private (non-reimbursed) appointments must be visible to the portal | Scope of what is published |
| Certificate/authentication requirements for the new platform | Whether existing qualified certificates carry over |
| Test-environment availability for the new platform | When anything can be tried |
| DES record structure | The whole of v2 |

**Everything in §4 below is conditional on these.** Nothing in this document should be built from today.

---

## 3. Gap analysis by area

### 3.1 Appointments — what breaks when a second writer appears

The current model assumes it is the only writer. Each assumption below is cited; together they define the work.

**A1 · Free time is derived, never stored.** `src/features/schedule/server/slots.ts:126-131` subtracts exactly one thing from the grid: rows in `tier1.appointments` with `status <> 'cancelled'`. There is no hold, lease or tentative state. If the portal reserves a slot before publishing it, NeuralMed will keep offering that slot to WhatsApp callers during the reservation window.

**A2 · Every appointment must be expressible in local configuration — the hardest structural fact.** `bookAppointmentForContext` requires an active local visit type (`appointments.ts:435-437`) and a local member with `role='physician'` (`:438-448`); both columns are `NOT NULL` with FKs to local tables (`0015_appointments.sql:26-27`). **The table cannot represent an inbound appointment that does not map to a local visit type and a local member.** An unmappable external appointment has no home, not even a degraded one. This is the single most important design consequence.

**A3 · Duration comes from local config, not from the booking.** `appointments.ts:456` computes `endsAt = startsAt + vt.durationMin`; there is no way to pass an explicit end time. Note the asymmetry: *reschedule* gets this right, preserving the record's own duration (`:542-544`), while *booking* does not.

**A4 · `channel` is a closed enum of internal origins, and the useful name is taken.** `CHECK (channel IN ('whatsapp','phone_ai','staff','portal'))` (`0015:33-34`), where `'portal'` means *NeuralMed's* patient portal. Set at three call sites only (`schedule/server/actions.ts:57`, `reception/server/staging.ts:202`, `assistant/server/confirmActions.ts:90`). `channel` answers "how was it booked", not "who owns it" — different questions, and conflating them is how sync state gets lost.

**A5 · Patient identity is phone-first, and booking creates.** `resolvePatient` (`appointments.ts:299-406`) requires `{name, phone}`, hard-rejects a missing or malformed phone (`:305-308`), and on a miss **creates a `tier2.patients` stub plus a tier1 account mirror** (`:379-403`). An appointment identified by CNP with no phone cannot pass through this function.

**A6 · Reminders are origin-blind in both directions.** `src/inngest/send-reminders.ts:60-77` has no origin predicate — it would send NeuralMed-branded reminders for externally created appointments — and silently drops any appointment whose patient has no E.164 phone, stamping the claim so it never retries (`:112-118`). The copy makes a promise that would be false for an externally owned appointment: *"Pentru reprogramare sau anulare, scrieți-ne în acest chat"* (`reception/server/messages.ts:313`).

**A7 · An unresolvable `patient_ref` degrades into invisibility.** No cross-schema FK (`0015:28`), and the promised nightly consistency check (`0015:8`) does not exist. The calendar renders the literal `"Pacient"` (`appointments.ts:221`); reminders skip. The sharpest edge: `upcomingAppointmentsForPhone` (`reception/server/agent.ts:215-260`) resolves *phone → patient_ref → appointments*, so **the reception agent would tell a caller they have no appointment while it sits on the calendar.**

**A8 · Every reader assumes every row is ours — including the money path.** No consumer filters by origin. `slots.ts:127`, `reports/server/trends.ts:55`, `reports/server/operational.ts:114`, `inngest/monthly-report.ts:46`, and critically `billing/server/invoices.ts:57-70`, which would draft a **private-price invoice** (hardcoded line `code: "CONS"`, `unit_cents` from `visit_types.price_cents`, `:84-89`) for a reimbursed CNAS appointment. This is the only inherited assumption that produces a wrong *number* rather than a wrong pixel.

**The exclusion constraint — help and hazard.** `appointments_no_double_booking` (`0015:41-45`) is the only invariant that survives a second writer for free: it holds even for a sync worker that bypasses the application. Keep it. But it fails closed with nowhere to land — `isDoubleBooking` (`appointments.ts:84-94`) recovers *conversationally*, offering alternative slots to a human on the line (`:472-482`). A sync worker has no one to ask, and the portal has already promised the patient that slot. There is no dead-letter table and no status value meaning "exists elsewhere, not accepted here". **The escape hatch is already in the data model:** the constraint is partial on `status <> 'cancelled'` and keyed on `physician_id` alone, so a cancel-then-insert supersede model never trips it and needs no schema change.

**Lost-update detection: there is none.** Both mutations filter on `(id, practice_id)` only (`appointments.ts:551-554`, `:594-598`) — no expected version, no expected `starts_at`. Two concurrent reschedules both succeed; last write wins; the caller cannot tell it overwrote someone. Reschedule is destructive (`:547-555` overwrites in place); cancel is not (`:591-599` flips status). And `updated_at` is unusable as an etag because the reminder cron and `reconfirm.ts` stamp it for unrelated reasons (H-8 in `audit-findings.md`). There is no tier1 audit log to fall back on — `audit.access_log` covers tier2 only (`src/lib/db/session.ts:14-25`).

### 3.2 Patient portal — what becomes redundant

`docs/cnas-esanatatea-mea-analysis-en.md:210-224` argues the portal's role narrows. **This audit finds the situation less exposed than that analysis assumes, for an unexpected reason: the NeuralMed portal barely does the thing that would become redundant.**

What it does today (`src/features/portal/server/actions.ts`): displays own visits with plain-language summaries (`:100-109`), own prescriptions as PDFs (`:110-115,187-229`), own consent status (`:116-121`). It is **read-only** — `:20` says so explicitly, and `PortalRecord` (`:44-49`) has no write path. It imports exactly one feature component (`portability/PortabilityCard`) and four primitives.

So:
- **Becomes redundant:** the record/prescription *viewing* — which is nearly all the portal currently is.
- **Remains uniquely valuable:** practice-specific pre-visit forms, declarations from controlled lists, practice communication, onboarding and consents, uploads to that practice. **None of these are implemented** (`audit-findings.md` §2 row 15; the nine patient actions at `docs/patient-record-implementation-en.md:1076-1090` are all `SPEC-ONLY`).

**The honest conclusion:** the state platform does not threaten the portal — it *clarifies what the portal should have been*. The reframing in `cnas-esanatatea-mea-analysis-en.md:224` ("your relationship with this practice", not "your medical record") is correct, and the work it implies is mostly unbuilt rather than mostly wasted. That is better news than the analysis assumes.

### 3.3 Patient record — structural coding for later export

Ranked by **cost of deferring** = how badly the information is destroyed at write time.

| Field | State | Reconstructable later? | Cost of deferring |
|---|---|---|---|
| **Allergies** | no table, no catalogue, free-text intake answer with no safety marker | **The text survives; knowing which text it is does not.** Practices author their own templates | **highest** |
| Dose / frequency / duration | free strings in `tier2.prescriptions.lines` (`tier2/schema.ts:317-318`) | yes — `"50 mg"`, `"2x/zi"`, `"7 zile"` parse deterministically, and the rows are immutable | medium-low |
| Medicine binding | catalogue-backed; editing the text clears `cimCode` (`MedicationLines.tsx:92-95`) | yes — drug text preserved, re-matchable | low |
| Patient insurance status at time of visit | not captured | **no — point-in-time, unrecoverable** | see note |
| CNAS service code per visit type | `visit_types` has no code; invoice line is the literal `"CONS"` (`billing/server/invoices.ts:84-89`) | yes — `visit_type_id` is on every appointment, so a later `cnas_code` column applies retroactively | low |
| CNP | nullable, collected only on the staff-typed path (`patients/server/actions.ts:296-302`) | yes — ask the patient | low |
| **ICD-10** | catalogue-only, server-revalidated | n/a | **none** |
| **Lab tests** | deterministic matching, ambiguity margin, printed name preserved on miss | n/a — re-matchable by design | **none** |

*Note on insurance status:* genuinely point-in-time and genuinely unrecoverable, but the current PIAS validates insurance server-side at import, so the authoritative answer is the state's, not the practice's. Revisit only if the new specification demands a claimed status.

**ICD-10 and lab tests are the two things this codebase already gets right for export.** Lab matching in particular (`src/features/lab/server/match.ts:41-44` — threshold *and* ambiguity margin, preferring a miss to a wrong link) is the pattern allergies should eventually follow.

### 3.4 Reporting

**Honest answer: nothing is needed in v0. Reporting is a read-side concern over data already captured.**

`src/features/billing/server/` is Stripe subscription plumbing plus practice-private invoicing; `src/features/reports/server/` is read-side aggregation with role scoping. Neither has a CNAS surface. The join graph SIUI would need already exists:

- appointment ↔ visit: `src/features/scribe/server/capture.ts:107-121` (±12h nearest booked/confirmed)
- invoice ↔ appointment: `0036_invoices.sql:14`, `UNIQUE (appointment_id)` at `:32`
- note ↔ visit ↔ patient with server-revalidated `icd10_codes text[]`: `src/lib/db/tier2/schema.ts:253`, `:350`
- prescriptions with nomenclator binding and price snapshot: `tier2/schema.ts:317-318`, `confirm.ts:300-322`
- CNP: `tier2.patients.cnp CHAR(13)` — whose own migration comment reads *"nullable until CNAS needs it"*
- practice CNAS contract data: `practices.cnas_contracted` + `cnas_details`, captured at onboarding (`src/features/onboarding/server/operational.ts:242-260`)

TASK-068's own plan (`docs/product-roadmap.md:323-325`) already specifies "CNP fetched at export time via narrow tier2 accessor" — a read-side seam. That instinct was right.

**Anti-recommendation:** do not add more `siui_*` columns. Two were added in anticipation at `0036_invoices.sql:23-25` and are referenced by exactly two lines in the whole repo — their own Drizzle declarations (`src/lib/db/tier1/schema.ts:757-758`). Dead for over a year. **This is the local, evidenced precedent for what pre-building against an unpublished specification costs.**

### 3.5 Issued documents and numbering

`docs/patient-record-implementation-en.md:235` and `:1126` require that referral and certificate series/numbers reconcile with statutory numbering. Today `tier2.referral_letters` (`0040`) exists; `document_template`, `medical_certificate`, series and numbering do not (`audit-findings.md` §2 row 12).

**This is genuinely not knowable yet.** Statutory numbering for CNAS forms is allocated by the state; whether the new platform changes allocation is undocumented. Building a numbering scheme now risks building the wrong one. `[UNKNOWN]`

---

## 4. The recommended abstraction seam

### 4.1 The seam already exists — do not build a new one

`bookAppointmentForContext`, `rescheduleAppointmentForContext` and `cancelAppointmentForContext` (`src/features/schedule/server/appointments.ts`) are called from exactly three policy layers:

| Caller | Policy it supplies |
|---|---|
| `src/features/schedule/server/actions.ts:57,77,91` | Clerk auth + Zod + `channel:'staff'` |
| `src/features/reception/server/staging.ts:196,222,243` | stage → read-back → patient confirmation → commit |
| `src/features/assistant/server/confirmActions.ts:85,100,112` | physician click + own-appointment re-check |

Each caller owns *policy*; the engine owns *domain*. That is textbook, and it arrived by good taste rather than design intent — which is why it is worth protecting rather than replacing.

**Two documented leaks:** `src/inngest/send-reminders.ts:61,157` (benign metadata stamps) and `src/features/reception/server/reconfirm.ts:107-121` (a real bulk status transition). The funnel is three-and-a-half call sites, not three.

### 4.2 Where the adapter goes, when it is needed

Siblings that *call* the engines with a system context — the way `send-reminders.ts:84` and `staging.ts:196` already do. Nothing below the seam is touched:

```
src/features/schedule/server/external/inbound.ts    // portal → NeuralMed
src/features/schedule/server/external/publish.ts    // NeuralMed → portal
```

For the outbound direction the codebase already has the right idiom — the injected function type with a production default, as with `OutboundTransport` (`src/features/reception/server/messages.ts:26-30`, defaulted at `:152` and `send-reminders.ts:100`). The appointment analogue is a one-type, one-default-parameter change on the day it is needed. **Do not add it now.** A function type with a single no-op implementation buys nothing that adding it later does not.

### 4.3 Does the architecture permit this cleanly? Mostly — with two named defects

**Defect 1 · Patient resolution sits on the wrong side of the seam.** `bookAppointmentForContext` takes `patient: {name, phone}` (`:414`) and calls `resolvePatient` internally (`:453`), which creates a tier2 row as a side effect. Patient identification is *policy* — phone for WhatsApp, staff-entered at the desk, CNP for a national portal — but it lives below the seam. An adapter for a CNP-identified patient must either fabricate a phone or widen the signature.

The correct shape is: the engine takes an already-resolved `patientRef`, and `resolvePatient` is exported for callers. Three call sites, behaviour-identical. **Not v0** — and there is a real argument for the current shape: booking-with-creation is genuinely atomic-feeling for the reception path, and `resolvePatient`'s advisory-lock logic (`:316-322`) is subtle enough that one caller is safer than three.

**Defect 2 · Duration is not overridable** (`:456`). An external appointment cannot carry its own window. Fix is an optional `endsAt` parameter, later.

**Verdict: the architecture permits the extension cleanly.** Both defects are signature-level and additive. Neither requires touching the transactional logic, the exclusion-constraint handling, or the RLS-audited tier2 paths. Constraint C3 — "no rewrites of working subsystems" — is satisfied with **zero v0 work**.

---

## 5. The one irreversible decision

Almost everything discussed here is an additive migration and belongs after v0. One thing is not, and it is not code.

> **Decide, in writing, that inbound external appointments must never auto-create `tier2.patients` rows.**

This is irreversible because the destroyed information is *legal*, not structural: **a lawful basis for processing a person's health data cannot be established retroactively.** Once a sync worker calls `resolvePatient` and it inserts a stub plus a tier1 account mirror (`appointments.ts:379-403`) from a portal feed, PHI exists in tier2 for a person the practice has never met, with no consent row (`0011_consents_active_unique.sql`) and nothing that honestly describes how it got there.

Cost of taking the decision now: **zero lines of code.** It is a written constraint on a future adapter. The implementation consequence — that unmatched external appointments land in a staging table rather than in `tier1.appointments` — follows later, and follows naturally from A2 above, which already makes such rows unrepresentable.

Everything else — `origin`, `external_id`, `sync_version`, `last_synced_at`, an events log, `cnas_code` on visit types, widening the `channel` and `status` CHECKs — is a nullable additive migration. Pre-sync rows are reconstructably ours by definition. The repo has already run the experiment of pre-building for CNAS and has two dead columns to show for it (§3.4).
