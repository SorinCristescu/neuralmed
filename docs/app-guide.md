# NeuralMed — Complete Application Guide

> Written 2026-07-22, against roadmap state 115/120 (main `5273afd`). This is the functional reference for the whole product: what each feature does, how to use it step by step, and the rules it enforces. UI copy is Romanian (quoted as it appears on screen); this document is in English per project convention. For hands-on verification steps see `docs/testing/manual-test-plan.md`; for build history see `docs/product-roadmap.md`.

---

## 1. What NeuralMed is

NeuralMed is a multi-tenant SaaS for Romanian medical practices ("cabinete"). It combines an AI medical scribe, practice management (appointments, patients, billing, reports), an AI-assisted WhatsApp/phone reception, a patient portal, and a separate operator control plane for running NeuralMed itself as a business.

The product is four applications sharing one codebase:

| Plane | Who uses it | Entry |
|---|---|---|
| **Public** | Anyone | `/` landing, `/demo` demo request, `/intake/[token]` patient intake |
| **Practice app** | Physicians, assistants, admins of a cabinet | `/dashboard` and everything in the sidebar |
| **Patient portal** | Patients (magic-link login) | `/portal` |
| **Platform HQ** | NeuralMed staff (superadmin, marketer, sales, financial) | `/today` and the platform sidebar |

### Core principles baked into every feature

- **Two-tier privacy model.** Non-medical operational data (tier 1) and medical data/PHI (tier 2) live in separate databases with separate credentials. Tier 2 is protected by PostgreSQL row-level security: every query runs inside a session scoped to one practice, one member, one role. The platform HQ plane can never read tier 2 — it operates on counts and operational metadata only.
- **Human-in-the-loop (🔴 confirm) for anything clinical.** AI output is always a *draft*. Notes, referral letters, and lab values become part of the record only after a physician reviews, optionally edits, and explicitly confirms. Confirmed records become read-only.
- **Fail-closed audit.** Every access to medical data writes an audit row *before* the data is touched. If auditing fails, the access fails.
- **Romanian-first.** All patient- and staff-facing copy is Romanian; timezone is fixed to Europe/Bucharest.
- **Dark-shipped compliance gates.** Two finished features ship disabled until legal sign-off: the Phase 9 patient-portal PHI path enablement (DPIA counsel review) and cross-org portability (`PORTABILITY_ENABLED`, §6 checklist in `docs/decisions/patient-portability.md`).

---

## 2. Accounts, roles, and access

### Roles inside a practice

A member has two independent dimensions:

- **`is_admin`** — can manage the organization: team, billing, operational settings.
- **`clinical_role`** — `physician`, `assistant`, or `none`. Physicians get the full clinical surface (notes, confirms, the assistant); assistants get schedule/patient access without confirm rights; `none` (e.g. a bookkeeper) sees only reports/notifications/settings.

What each capability unlocks:

| Capability | Derived from | Unlocks |
|---|---|---|
| `manage` | is_admin | Organizație admin actions, Setări → Facturare, Setări → Operațional |
| `clinical` | clinical_role ≠ none | Pacienți, Medicație, Formulare, offline note sync; physician additionally: confirms, Ask-NeuralMed, Setări → Asistent |
| `schedule` | clinical_role ≠ none | Programări |

Gating is enforced server-side, not just hidden in the nav — pasting a URL you're not entitled to returns 404/denied.

### Platform roles

NeuralMed staff identity is separate from practice membership. A **superadmin** (Clerk id listed in the `SUPERADMIN_CLERK_IDS` env var) sees everything; other staff have one role: `marketer` (users + campaigns), `sales` (clients + users), `financial` (clients + billing + financial). Practice users can never reach the platform plane.

### Signing in

- **Practice staff**: email/password or Google SSO via `/sign-in`; accounts belong to Clerk organizations (one org = one cabinet). A user can belong to several cabinets and switch via the sidebar org dropdown; creating another cabinet is `/organizations/new`.
- **Patients**: passwordless magic link; the portal binds their login to their patient record by verified email/phone on first sign-in.
- **Platform staff**: normal sign-in; access comes from the staff registry or the superadmin env list.

---

## 3. Getting started: onboarding a practice

**Where:** `/onboarding` (you land here automatically after sign-up if you have no organization).

**How to use:**
1. Enter the practice name and choose the specialty.
2. Set working hours (used by scheduling and the reception AI).
3. Declare yourself a physician (or not — you can be an admin-only owner and invite physicians later).
4. Finish → you land on `/dashboard` with a ready practice.

**What happens behind the scenes:** the practice gets starter form templates for its specialty seeded from the platform's default catalogue (operator-managed — see §12), default settings, and your membership with the roles you declared.

**Inviting the team:** go to **Organizație** (`/account`) → invite by email → after they accept, set their clinical role and admin flag. The member list shows everyone's roles.

---

## 4. Dashboard — "Azi" (`/dashboard`)

The physician's home screen. Three blocks:

- **Review queue** — visits with unconfirmed AI drafts waiting for your 🔴 confirm. The count is your outstanding clinical-review debt; it drops as you confirm.
- **Task list** — actionable items from every source: WhatsApp reception ("patient needs help"), follow-up replies, patient recalls, manual tasks. Complete a task to clear it; each shows its source label.
- **Feedback card** — appears once around day 30 and once around day 90 of your practice's life: a short structured questionnaire that feeds NeuralMed's product feedback pipeline. Submit once and it disappears.

---

## 5. Appointments & scheduling — "Programări" (`/appointments`)

**What it does:** a full practice calendar (day/week views) for booking patients with physicians, respecting working hours.

**How to use:**
1. Click a slot (or "new appointment"), pick the patient (search by name/phone), physician, duration.
2. Overlapping bookings for the same physician are refused/warned.
3. From an appointment you can generate an **intake link** (see §6) and see its intake responses once submitted.

**Connected automation:**
- **Reminders** — a background job runs every 15 minutes and sends WhatsApp reminders for upcoming appointments (idempotent: never duplicates).
- WhatsApp reception (§16) can create bookings/booking-requests directly from patient messages.

---

## 6. Patient intake forms (`/intake/[token]`, public)

**What it does:** lets a patient fill in a pre-visit questionnaire from home, without an account.

**How to use (staff side):**
1. From the appointment (or patient record), generate the intake link and send it to the patient (typically via WhatsApp).
2. The patient opens the tokenized URL — no login — fills the form built from your intake template, and submits.
3. Responses appear attached to the appointment/visit; the physician sees them in the pre-visit context.

**Rules:** tokens are single-use/limited; an invalid or reused token shows a friendly Romanian error and never leaks data.

---

## 7. Patients — "Pacienți" (`/patients`)

**What it does:** the patient registry (tier 2, RLS-protected per practice).

**How to use:**
1. **Create**: full name, CNP (validated 13 digits), phone (E.164), email. Phone/email matter — they're how the portal, WhatsApp, and notifications reach the patient.
2. **Search** the list by name or phone.
3. **Open the record** (`/patients/[id]`) — the hub for one person: demographics, GDPR **consent status** (record/verify consent here; it's also surfaced to the patient in the portal), the **lab results panel** (§10), the **pre-visit brief** and **Start Visit** button (§8), and — only when portability is enabled — the "Istoric extern" panel (§14).

---

## 8. The AI scribe: visits, notes, confirms (`/visits/[id]`)

The core of the product. A visit moves through: **recording → transcribing → draft → confirmed**.

### 8.1 Pre-visit brief

Above the visit panel, a deterministic (no-AI) recap of the patient's last confirmed encounters with *you*: headline complaints, ICD codes, active prescription lines. It is composed strictly from your own confirmed notes — nothing generated, nothing from other physicians.

### 8.2 Recording a consultation

1. On the patient record press **Start Visit** → choose recording.
2. Speak normally during the consultation (Romanian medical speech; Deepgram STT).
3. Stop → the audio uploads, transcription runs, and the AI drafts a structured note into your clinical-note template's fields.
4. The AI only ever sees redaction-gated content — direct identifiers are stripped before any model call, then merged back for display.

Interruptions (phone call, screen lock on iPhone PWA) are handled by the capture harness; a stuck visit (crashed mid-transcription) is recovered by a background sweeper every 15 minutes — recordings are never silently lost.

### 8.3 Manual notes

No audio? Choose the manual path and type into the same structured template. Manual notes work **offline**: write them with no connection and they sync automatically when you're back online.

### 8.4 Confirming (🔴)

Review the draft field by field, edit anything, then **confirm**. Only then:
- the note becomes part of the permanent record (read-only from now on),
- the visit status becomes `confirmed`,
- the plain-language **visit summary** is generated for the patient portal,
- downstream features unlock (referral letter, billing optimization counting, follow-ups).

An unconfirmed draft is never shown to patients and never used by any automation.

---

## 9. Referral letters (`ReferralPanel` on confirmed visits)

**What it does:** drafts a specialist referral letter ("bilet de trimitere") from the confirmed note.

**How to use:**
1. On a **confirmed** visit, open the referral panel → **generate**. The model writes prose from redacted note content only; the patient's identity is merged in afterwards, outside the model.
2. Edit the draft text — it's yours.
3. **Confirm** (🔴) → the PDF activates.
4. Download the letterhead PDF at `/referrals/[id]/pdf` — practice header, patient identity, your final text.

The panel does not exist on unconfirmed visits.

---

## 10. Lab results (panel on the patient record)

**What it does:** stores laboratory results against the patient, linked to a reference catalogue of ~1,500 tests (Synevo + MedLife, refreshed monthly).

**How to use:**
1. On `/patients/[id]` → lab panel → **add result**: pick the test from the catalogue, enter value, unit, and the reference range **exactly as printed by the issuing lab**.
2. The entry saves as a draft; the treating physician **confirms** each value (🔴), locking it.
3. Optionally tick the notify checkbox on confirm → the patient gets a WhatsApp message saying results are **available** — deliberately with zero clinical content (no values, no test names). Interpretation happens in consultation.

**Deliberate design rules:** there is *no* automatic normal/abnormal flagging anywhere — the app stores ranges as issued and never compares. This keeps the feature outside medical-device territory (see `docs/decisions/cds-legal-review.md` for the same posture on clinical decision support: assume it IS a device and do not build).

---

## 11. Medications reference — "Medicație" (`/medications`)

**What it does:** the full ANMDMR Romanian drug nomenclature (~32,000 medicines) as a searchable reference.

**How to use:** search by commercial name or active substance, filter/sort, open a detail modal for composition, form, and RCP information. Inside a note draft, prescription lines autocomplete from the same database. Data refreshes weekly from ANMDMR via background sync; anomalies land in the platform anomaly queue (§19).

Prescriptions written in confirmed notes render as letterhead PDFs, downloadable by the patient from the portal (`/portal/prescriptions/[id]/pdf`).

---

## 12. Forms & template builder — "Formulare" (`/forms`)

**What it does:** every structured document in the app (clinical notes, intake questionnaires, consents) is a versioned form template you control.

**How to use:**
1. `/forms` lists your templates with kind, status, and version. New practices start with specialty starter templates seeded from the platform defaults.
2. **Create** from a starter, from scratch, or **from upload**: upload a photo/PDF of your existing paper form and the AI drafts a matching template — always as a draft for your review, never auto-published.
3. **Edit** in the builder (`/forms/[id]`): drag fields from the palette onto the canvas, set labels, types, required flags.
4. **Publish** — validation runs first; published versions are immutable (a confirmed note forever references the exact version it was written against).

**Permissions:** clinical-note templates are physician-only; admins manage non-clinical kinds (intake, consent).

---

## 13. Patient portal (`/portal`)

**What it does:** gives patients read access to their own record — and nothing else.

**How to use (patient's perspective):**
1. Sign in with a magic link sent to your email. On first sign-in the account binds to your patient record by matching your *verified* email/phone (if you attend several NeuralMed practices, the first bind takes the oldest record; further practices require the CNP-verified linking flow, §14).
2. See your **visits with plain-language summaries** (only confirmed ones — never raw notes), download **prescription PDFs**, and view your **consent status**.
3. Everything is enforced by row-level security keyed to your login: URL manipulation toward other patients' documents returns 404.

If your email matches no patient record, you get a calm empty state — ask your practice to add/correct your contact details.

---

## 14. Cross-org portability — **dark feature** (`PORTABILITY_ENABLED`)

**Status: fully built, disabled in production** until the counsel checklist in `docs/decisions/patient-portability.md` §6 is signed. Never enable outside a test environment before that.

**What it does when enabled:** a patient who attends multiple NeuralMed practices can unify their portal and *choose* to let one practice read their visit summaries from another.

**How it works (patient, in the portal — "Istoricul meu — cabinete conectate"):**
1. **Link another practice**: enter your CNP (13 digits). The check happens inside the medical tier — the CNP never leaves it. Wrong CNP → refused and audited; 3 failures/day → rate-limited.
2. **Grant access**: pick which cabinet may read summaries from which ("X poate citi rezumatele de la Y"). Grants are per-direction and name both practices explicitly.
3. **Revoke** with one click — access cuts immediately; re-granting reuses the same record (full history preserved).

**How it looks practice-side:** on the patient record, an "Istoric extern (cu consimțământul pacientului)" panel lists granted foreign **summaries only** — never notes, labs, or documents — labeled with the source practice. Every read is audited with both practice ids.

**Hard limits by design:** summaries-only scope, patient-context-only grant creation (a practice cannot manufacture its own grant), stamp-revocation (grants are never deleted, only revoked).

---

## 15. Reports — "Rapoarte" (`/reports`)

- **Overview** (`/reports`): revenue, scheduling (bookings, no-shows), and utilization (booked hours) reports with date ranges, plus file export (`/reports/export/[key]`).
- **Trends dashboard** (`/reports/dashboard`): six-month trends — revenue, no-show rate, booked hours — rendered as lightweight CSS bars (no chart library, by bundle-budget design).
- **Monthly report**: generated automatically on the 1st; emailed to admins when email is configured, always available in-app.

All reports are tier-1 aggregates: money, counts, and hours — never clinical content.

---

## 16. WhatsApp reception & patient communications

**What it does:** the practice's WhatsApp number becomes an AI-assisted receptionist.

**Inbound (patient writes to the practice):**
- Deterministic triage answers first: booking requests, opening-hours questions, quick-reply menus ("1"/"2").
- **Emergency keywords** (configurable in Setări → Operațional) trigger an immediate escalation script and a staff task — the AI never improvises on urgent messages.
- Anything needing a human becomes a **task** on the dashboard.
- The webhook is signature-verified and fails closed; conversation state is per-patient, PHI-safe.

**Outbound (automated, all idempotent, all respecting the WhatsApp 24-hour template window):**
- **Reminders** for upcoming appointments (every 15 min sweep).
- **Follow-ups** after confirmed visits; patient replies are classified ("all good" vs "needs help" → task).
- **Recalls**: every Monday the recall job finds patients inactive longer than your configured interval (Setări, 1–36 months) and creates recall tasks for the physician — capped at 20 per physician per run, deduplicated against open tasks.
- **Lab availability notifications** (§10) ride the same queue.

Opt-outs and consent are respected before any outreach renders.

---

## 17. Voice AI phone fallback

**What it does:** when the practice can't answer the phone, Twilio forwards the call to an AI voice agent (Romanian, streaming STT/TTS) that can take booking requests and messages; results land as tasks.

**How to use:** configure forwarding rules and behavior in **Setări → Operațional**. Without the voice stack configured, callers hear a polite Romanian unavailable message — the feature degrades gracefully, never dead air.

---

## 18. Ask-NeuralMed assistant (physician-only)

**What it does:** a launcher (bottom corner, physicians only) opening an assistant that answers questions grounded in *your practice's* confirmed data — "Ce tratament are pacientul X?", "Câte vizite am avut săptămâna asta?".

**Rules:** answers come only from data your session may access (RLS applies to the assistant too — it cannot see other practices); voice input/output supported; behavior configured in **Setări → Asistent** (physician-only page).

---

## 19. Settings (`/settings`)

| Page | Who | What |
|---|---|---|
| **Facturare** (`/settings/billing`) | admin | Subscription tier, status, seats; Stripe-backed checkout/upgrade. Shows a calm "not configured" state without Stripe. |
| **Facturi** (`/settings/invoicing`) | admin | Practice invoices (generated nightly from confirmed, billable activity), each downloadable as PDF (`/settings/invoicing/[id]/pdf`). Also hosts the **billing optimization alert**: confirmed visits from the last 60 days with no invoice are flagged — alert-only, nothing is ever auto-created. |
| **Operațional** (`/settings/operational`) | admin | Phone-AI fallback forwarding, triage/emergency keywords, recall interval, reception behavior. |
| **Asistent** (`/settings/assistant`) | physician | Ask-NeuralMed toggles. Non-physicians get a 404. |

**Notifications** (`/notifications`) collects in-app events (confirms, tasks, system notices) with mark-as-read; optional browser **web push** when VAPID keys are configured (silent no-op otherwise).

---

## 20. Platform HQ — the operator control plane

A separate application at `/today` for running NeuralMed the business. **It never touches medical data** — structurally: the platform code cannot import the tier-2 database client (lint-enforced), and its reports are counts-only.

| Page | Cap | What it does / how to use |
|---|---|---|
| **Azi** (`/today`) | all staff | KPI tiles + onboarding funnel across all client practices. |
| **Clienți** (`/clients`, `/clients/[id]`) | sales, financial | Practice directory: onboarding state, tier, activity; client detail drill-down. |
| **Pacienți** (`/users`) | sales, marketer | Patients' portable accounts of real cabinets (appointment, invoice or portal link), with URL-persisted filters. |
| **Baze de date** (`/platform/databases`) | superadmin | Reference-data ops: medicines (ANMDMR) and lab-test catalogues, manual resync triggers, and the **anomaly queue** (`…/anomalies`) with per-kind resolution guidance. Also the **Formulare** tab: the operator-managed default form-template catalogue — edit/publish starters (same validation as practice forms); marking one INACTIVE is a kill switch that removes it from every practice's starter list immediately. |
| **Campanii** (`/platform/campaigns`) | marketer | GDPR-native B2B prospecting CRM: cabinet targets (CUI-validated, deduplicated), CSV import (CJAS/ONRC lists, `,` or `;`), pipeline board, per-target activity log (append-only — the database refuses edits/deletes), and the **opt-out registry** (stored as hashes, never raw contact data) which *blocks* outreach pipeline transitions for matching targets. **Demo bookings** from the public `/demo` page appear here. No automated outreach exists — contacting prospects is manual and logged. |
| **Facturare** (`/platform/billing`) | financial | Read-only per-client subscription state (tier, status, grace, Stripe link-out). Mutations happen in the Stripe dashboard, deliberately. |
| **Financiar** (`/platform/financial`) | financial | MRR/ARR roll-ups (labeled as at-list-price estimates), tier mix, churn events from the append-only billing-events log. |
| **Rapoarte** (`/platform/reports`) | all staff | Cross-client trends fed by a nightly counts-only rollup (practices by onboarding state, confirmed-note volume). |
| **Echipa** (`/platform/settings`) | superadmin | Platform staff management: invite staff, assign the single role. Staff can enable **web push** for operational events: new practice signup, payment failed, new demo request. |

---

## 21. Background automation (Inngest)

Everything scheduled runs through Inngest; locally, the dev server (`npx inngest-cli dev`) shows and lets you trigger every function. The roster:

| Job | Schedule | Does |
|---|---|---|
| send-reminders | every 15 min | WhatsApp appointment reminders |
| send-followups | every 15 min | Post-visit follow-up messages |
| sweep-stuck-visits | every 15 min | Recovers visits stuck mid-pipeline |
| generate-invoices | daily 02:00 | Practice invoice generation |
| platform-rollup | daily 04:00 | Counts-only stats for platform reports |
| heartbeat | daily 06:00 | Ops liveness log |
| check-medicines-staleness | daily 06:00 | Flags stale reference data |
| recall-inactive-patients | Mon 05:00 | Patient recall tasks |
| sync-anmdmr / sync-rcp | weekly | Medicines nomenclature refresh |
| sync-lab (Synevo/MedLife) | monthly | Lab catalogue refresh |
| monthly-report | 1st, 06:00 | Practice monthly report |
| *(event-driven)* | — | process-visit-recording, generate-visit-summary, classify-followup-response, draft-form-from-upload |

All jobs are idempotent (safe to re-run) and iterate per practice — the RLS model forbids cross-practice sweeps by construction.

---

## 22. Compliance & data rights operations

- **Audit log**: every medical-data access (staff, patient, system, cross-org) is recorded in `audit.access_log` — who, which practice, which action, which resource — written fail-closed *before* the access.
- **GDPR Art. 15/20 patient export**: `scripts/export-patient-record.mts <patientId>` produces a checksummed JSON package (record, appointments, intake, conversations, audit slice) under `exports/` (gitignored) and self-audits as `patient.export`. Runbook: `docs/runbooks/gdpr-requests.md`.
- **Practice offboarding export**: `scripts/export-practice-offboarding.mts <practiceId>` — the complete 20-section practice package. Runbook: `docs/runbooks/offboarding-export.md`.
- **Consent**: captured per patient (§7), visible to the patient (§13); prospecting opt-outs enforced structurally (§20).
- **Key decision docs**: `docs/compliance/dpia.md`, `docs/decisions/patient-portability.md`, `docs/decisions/cds-legal-review.md`.

---

## 23. Integrations & graceful degradation

Every external service is optional-but-degrading, never crashing:

| Service | Powers | Without it |
|---|---|---|
| Anthropic (Claude) | Note drafting, summaries, referrals, assistant, triage classify | AI features unavailable; manual paths remain |
| Deepgram | Speech-to-text (scribe, voice line) | Recording path off; manual notes work |
| Twilio | WhatsApp + voice line | Reception/comms off; webhook fails closed |
| Stripe | Subscriptions, billing webhook | Billing UI shows "not configured" |
| Resend | Email (invites, monthly report) | Emails silently skipped; in-app equivalents remain |
| ElevenLabs | Landing voice (Ava), TTS | Landing stays silent |
| VAPID (web push) | Browser push for staff and platform | Push is a silent no-op; in-app notifications unaffected |
| Redaction sidecar | PHI stripping before model calls | **Fails closed** — AI features block rather than leak |
| Sentry / PostHog | Errors / product analytics | No-ops |

---

## Appendix: URL map

**Public** `/` · `/demo` · `/intake/[token]` · `/sign-in` · `/sign-up`
**Practice** `/onboarding` · `/dashboard` · `/appointments` · `/patients` · `/patients/[id]` · `/visits/[id]` · `/medications` · `/forms` · `/forms/[id]` · `/reports` · `/reports/dashboard` · `/notifications` · `/account` · `/organizations/new` · `/profile` · `/settings/{assistant,billing,invoicing,operational}` · `/referrals/[id]/pdf` · `/reports/export/[key]` · `/settings/invoicing/[id]/pdf`
**Portal** `/portal` · `/portal/prescriptions/[id]/pdf`
**Platform** `/today` · `/clients` · `/clients/[id]` · `/users` · `/platform/{databases,databases/anomalies,campaigns,billing,financial,reports,settings}`
**Webhooks/API** `/api/inngest` · `/api/webhooks/{clerk,stripe,deepgram}` · `/api/webhooks/twilio/{whatsapp,voice}` · `/api/assistant/{voice,tts}` · `/api/tts` · `/api/voice/turn`
