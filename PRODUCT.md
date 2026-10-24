---
name: NeuralMed
register: product
language: ro
updated: 2026-10-19
---

# NeuralMed — Product

What the product is, who it serves, what it does today and what it must never
do. Written for agents and new team members; derived from the shipped code
(paths cited) and the product docs in `docs/`. Visual system: `DESIGN.md`.
When this file and an older doc disagree, the code wins, then this file.

## 1. Summary

NeuralMed is a multi-tenant SaaS for small, owner-led Romanian medical
practices (1–6 physicians). It **automates the work around the medical act —
reception, clinical documentation, patient follow-up, administrative and CNAS
paperwork — without ever automating the clinical decision**. The AI drafts,
routes and redacts; the physician confirms, decides and signs.

The wedge is the **AI scribe**: a consultation is recorded, transcribed in
Romanian, redacted, and turned into a draft note in the practice's own form;
the physician confirms it field by field. Around it sits a practice platform:
calendar and reception (WhatsApp, AI phone line, kiosk), patient record,
forms, medical documents, follow-up, reports, and a platform back office.

Positioning (`docs/product-vision.md` §3–4): the only product combining a full
AI scribe, CNAS integration, GDPR built into the architecture, and Romanian.
Local incumbents (MedSoft, Charisma, BizMedica) cover admin and billing;
international scribes (Abridge, Nabla, Heidi) are English-first with no CNAS.
Tagline (locked): **„Mai puțin timp pe documentație. Mai mult timp cu
pacientul.”** / "Less time on documentation. More time with the patient."

## 2. Register

| Surface | Register | Language | Address |
|---|---|---|---|
| App (`src/app/(practice)`, `(platform)`, `(patient)`, `(kiosk)`) | Product — a precision instrument used all day | Romanian | Formal: „dumneavoastră”, „apăsați” |
| In-app docs (`/documentatie`, `content/docs`) | Product | Romanian | Formal |
| Marketing site (`src/app/(public)/(marketing)`) | Brand | Romanian | Currently informal „tu” — see §11 |
| Patient messages (WhatsApp, voice, SMS) | Product, patient-facing | Romanian | Formal, short |
| Repo docs, code comments, this file | Internal | English | — |

## 3. Users and personas

| Persona | Who | Jobs to be done |
|---|---|---|
| **Owner-physician** (buyer) | Specialist running a 1–6 doctor practice, usually chronic-care specialties (cardiology, endocrinology, internal medicine), Bucharest first. Persona „Dr. Elena Mărculescu, 47, cardiolog”. Single decision maker. | Finish notes before leaving the office; stop typing during consultations; keep CNAS paperwork right; see how the practice is doing; set up the team once. |
| **Invited physician** | Doctor working in someone else's practice. | Same clinical jobs; owns their own clinical data — the owner cannot read it. |
| **Assistant** (asistent medical) | Nurse/assistant doing clinical support. Persona „Ioana”. | Prepare visits, handle consents, follow-up tasks; never signs. |
| **Receptionist** (recepționer) | Front desk. | Book, confirm, move and cancel appointments; call patients flagged by the confirmation alert; hand the kiosk tablet. Calendar only — no clinical records. |
| **Patient** | Often older and chronic. Persona „Mihai, 68”, prefers the phone. | Book and confirm by WhatsApp or phone; fill forms before the visit; get prescriptions and letters; see their record in the portal. |
| **Platform staff** | NeuralMed employees: superAdmin, sales, marketer, financial. | Onboard and support cabinets, run the template library and reference databases, billing, campaigns. |

## 4. Roles and permissions (as coded)

Practice members (`src/lib/auth/capabilities.ts`) have an `isAdmin` flag and
one clinical role: `physician | assistant | receptionist | none`.

| Capability | Rule | Unlocks |
|---|---|---|
| `canManage` | `isAdmin` | Organizație (settings, members, invoices, CNAS, reception AI), admin forms (consents, admin docs) |
| `canClinical` | physician or assistant | Datele clinice in the Fișa pacientului, Medicație, clinical forms |
| `canSchedule` | any clinical role incl. receptionist, or an admin | Programări (calendar), forms links, kiosk |
| `isPhysician` | physician | Scribe capture/review/confirm, signing notes, prescriptions, issuing documents, the AI assistant |

- Capabilities are a **union**: an owner-physician sees admin and clinical
  pages. Navigation is UX only; **security is Postgres RLS**
  (`src/lib/db/session.ts`).
- **Clinical rows are private to the treating physician**, even from the
  owner-admin (`docs/prd.md` §9).
- Every member sees the Pacienți list and Datele de identitate (identity, insurance, appointments, forms status); clinical data stays with physicians and assistants, gated per read on the server (spec #1, D18–D19). An admin with clinical role `none` schedules like reception.
- Platform staff (`src/lib/auth/platform-capabilities.ts`): superAdmin only
  via the `SUPERADMIN_CLERK_IDS` env allowlist (never grantable in-app);
  `sales`, `marketer`, `financial` see subsets (clients, users, billing,
  campaigns); reference databases and the template library are superAdmin-only.
- Older docs (`docs/prd.md` role matrix) list three roles and give assistants
  less access; the code above is authoritative.

## 5. Feature inventory

Status: **Shipped** · **Partial** (works, with known missing pieces) ·
**Dark** (built, switched off) · **Planned** · **Won't build**.
Roadmap: 115/120 tasks done (`docs/product-roadmap.md`).

### Practice setup
| Feature | Status | Where |
|---|---|---|
| Sign-up / sign-in (Clerk, Romanian), create cabinet, onboarding wizard (Date cabinet → Adresă → Echipă → Program și servicii) | Shipped | `src/app/onboarding`, `src/features/onboarding` |
| Members, invites, roles; Organizație settings (date, siglă, membri, recepție, facturi, CNAS și semnătură) | Shipped | `src/app/(practice)/account` |
| Schedule (program) and visit types editable after onboarding | **Missing** — wizard only | §11 |
| Subscription (Stripe), seats, grace/read-only | Shipped | `src/features/billing` |

### Scheduling and reception
| Feature | Status | Where |
|---|---|---|
| Calendar: Zi / Săptămână / Lună / An / Agendă, physician filter, drag to move, total badge | Shipped | `src/components/features/schedule/calendar` |
| Statuses Programat → Confirmat → Finalizat / Neprezentat / Anulat; **Confirmă** button | Shipped | `calendar/types.ts`, `dialogs.tsx` |
| Confirmation alert: unconfirmed appointment pulses orange↔red from 30 min before start; orange border after | Shipped | `calendar/helpers.ts` `confirmationAlert` |
| Automatic **Neprezentat** for booked appointments past their start (cron, 5 min) | Shipped | `src/features/schedule/server/no-show.ts`, `src/inngest/mark-no-shows.ts` |
| WhatsApp reception: booking, deterministic urgency triage, hand-off to staff | Shipped | `src/features/reception` |
| Memento e-mail 24 h before, at every Cabinet, with the forms still missing (no T-2h) | Shipped | `src/inngest/send-reminders.ts`, `src/features/schedule/server/reminder.ts` |
| WhatsApp reconfirmation by reply („da”) | **Partial** — `reconfirmNextAppointment` never called | §11 |
| AI phone line (Twilio + ElevenLabs), forwarding, emergency keywords | Shipped, **Premium** | `src/features/voice`, `services/voice-relay` |
| Kiosk tablet at reception (pairing, patient fills forms) | Shipped | `src/app/(kiosk)`, `src/features/kiosk` |

### Patients and clinical
| Feature | Status | Where |
|---|---|---|
| Patient list, Fișa pacientului (Fișa medicală, Istoric vizite, Tratamente, Analize, Documente, Consimțăminte) | Shipped | `src/app/(practice)/patients` |
| Patient-proposed record changes (Propuneri de modificare, Acceptă/Respinge) incl. from the pre-visit questionnaire | Shipped | `src/features/intake/server/record-projection.ts` |
| Lab results (manual + catalogue; no abnormal flag by design) | Shipped | `src/features/lab` |
| Medicines catalogue / RCP reference | Shipped | `src/features/medicines` |
| **AI scribe**: capture → Romanian STT → PHI redaction → extraction into the practice form → per-field review (Confirmă / Editează / Respinge) → physician confirms and signs | Shipped, **Professional+**; go-live gated on TASK-029 (STT benchmark) and TASK-030 (iPhone capture) | `src/features/scribe`, `docs/decisions/` |
| Manual consultation (no recording), offline sync | Shipped | `src/features/scribe` |
| Pre-visit questionnaire (Chestionar pre-consultație) feeding the record | Shipped | `src/features/intake` |
| Vitals / investigation orders tables | Partial — no writers | `docs/clinical/` |
| Cross-practice patient portability | **Dark** (`PORTABILITY_ENABLED`) | `docs/decisions/patient-portability.md` |
| Drug-interaction / clinical decision support | **Won't build** (MDR Rule 11) | `docs/decisions/cds-legal-review.md` |

### Forms and documents
| Feature | Status | Where |
|---|---|---|
| Form builder (visual, versioned, autosaved drafts, publish), kinds: Notă clinică, Chestionar pre-consultație, Consimțământ, Document medical, Document administrativ, Follow-up; safety field types ICD-10, medication, allergy, red-flag; fields saved to the medical record | Shipped | `src/features/forms`, `src/components/features/form-builder` |
| Starter library (specialty notes, consents, intake) + **platform template library** (Șabloane: draft, publish, change note, „Modificare impusă legal”) | Shipped | `src/features/platform/server/formTemplates.ts`, `/platform/templates` |
| Library update adoption („Preiau actualizarea”) | **Partial** — ordinary updates fail; mandated ones need an admin click | §11 |
| Emite document: prescription, **Scrisoare medicală (Anexa 43) as a form** pre-filled from the visit and validated against nomenclatures, PDF archived on the patient; scrisoare de trimitere panel | Shipped | `src/features/documents` |
| CNAS statutory forms with series (bilet de trimitere, concediu medical…) | Planned — listed, disabled | `docs/neuralmed-medical-documents.md` |
| Signature: handwritten + parafă on print | Shipped (v0) | `src/features/documents/server/sign-step.ts` |
| Qualified e-signature (PAdES) | Planned | `docs/brief-digital-signature-en.md` |
| E-prescription (SIPE), SIUI monthly reporting | Planned / **blocked** (TASK-068 waits on the import format) | `docs/cnas-pias-integration.md` |
| CNAS insured-status and referral checks via the clinic computer agent | Partial | `src/features/cnas`, `services/cnas-agent` |

### Patient communication and portal
| Feature | Status | Where |
|---|---|---|
| Form links `/f/[token]`, intake `/intake/[token]` | Shipped | `src/app/(public)` |
| Patient portal: Dosarul meu, rețete, consimțăminte, declarații | Shipped | `src/app/(patient)/portal` |
| Follow-up messages after a visit, AI classification of replies, tasks | Shipped | `src/features/followup`, `src/features/tasks` |
| Patient notified when staff move/cancel/book | **Missing** | §11 |

### Assistant, reports, platform
| Feature | Status | Where |
|---|---|---|
| „Ask NeuralMed” physician assistant: text, voice input, spoken answers (opt-in), wake word, write actions behind confirmation cards | Shipped; the unredacted-PHI context path is **Dark** for real practices until DPIA sign-off | `src/features/assistant` |
| Reports: operational, clinical, financial, export; dashboard | Shipped (`/reports/dashboard` has no entry link) | `src/app/(practice)/reports` |
| Patient invoices | Shipped | `src/app/(practice)/invoices` |
| Platform HQ: Azi, Clienți, Utilizatori, Baze de date, Șabloane, Campanii, Facturare, Financiar, Rapoarte, Setări | Shipped | `src/app/(platform)` |
| **Documentație** — in-app docs, role-filtered, annotated screenshots, drift CI | Shipped, with annotated screenshots | `content/docs`, `docs/plans/documentatie.md` |
| Multi-location practices, live in-office voice rescheduling | Planned (deferred) | roadmap TASK-093/095 |

## 6. Plans and business model

From the code (`src/features/billing/server/stripe.ts`,
`src/lib/auth/requireTier.ts`):

| Plan | €/month | Trial | Unlocks |
|---|---|---|---|
| Starter | 149 | — | Practice platform: calendar, reception, records, forms, documents |
| Professional | 349 | 14 days | + AI scribe |
| Premium | 599 | — | + AI phone line and call forwarding |

- The base fee includes the owner's seat; each additional physician is a
  Stripe seat line (per-tier seat price from env).
- `grace` billing status = **read-only, AI off** for the whole practice.
- Go-to-market: founder-led sales, physician referrals, no paid ads in years
  1–2; year-1 target 15 paying clinics (`docs/VISION.md`).
- The marketing pricing page (`src/components/features/marketing/pages/pricing.tsx`)
  advertises different plans (Start / Cabinet / Clinică, doctors included,
  annual discount) — placeholders, see §11.

## 7. Principles

1. **The physician always signs.** Nothing enters the record without an
   explicit human confirmation — per field for AI drafts, per line for
   prescriptions.
2. **The AI routes; it never triages, diagnoses or prescribes.** Urgency
   detection is deterministic keyword triage that escalates to humans and 112.
3. **Uncertainty escalates to a human**, never to a guess.
4. **Forms are the configuration language.** The practice's form schema is the
   AI's extraction contract; new needs become form fields, not code paths.
5. **Speed to the first confirmed note** is the success metric for the scribe.
6. **Degrade gracefully** mid-consultation: offline manual notes sync later; a
   failed AI step falls back to manual entry, never blocks the doctor.
7. **GDPR-native, EU-resident.** Privacy is architecture, not a setting.
8. **Human-first channels, AI as fallback** for patients (reception staff
   first, WhatsApp bot and phone AI behind them).
9. **Say what we are not, first.**

## 8. Non-goals (won't build)

- Diagnosis, treatment recommendations, or clinical decision support
  (treated as a medical device under MDR Rule 11 — `docs/decisions/cds-legal-review.md`).
- Automatic prescribing; clinical scores are recorded, never computed.
- Interpreting results for patients.
- Hospitals or large clinics; third-party EHR integrations.
- Anthropomorphic AI („NeuralMed thinks…”).

## 9. Compliance constraints (agents must respect)

- **Data tiers:** `tier1` (non-PHI), `tier2` (PHI), `audit` (insert-only),
  separated by Postgres roles + RLS; CI isolation suite is blocking
  (`TIER2_ALLOWLIST.md`, `tests/isolation`). Never import tier2 code outside
  the allowlist.
- **Redaction before any LLM call** (regex → spaCy → Haiku,
  `services/redaction`). Jobs, analytics, logs and error tracking carry IDs
  only, never PHI.
- **No hard delete** of clinical records (Law 95/2006); archive instead.
- Consent (incl. audio recording) per Law 46/2003; GDPR Art. 9, Law
  190/2018, ANSPDCP Decision 174/2018.
- Practice = controller, NeuralMed = processor; sub-processors in
  `docs/compliance/dpa-register.md`. **DPIA is a draft without counsel
  sign-off** (`docs/compliance/dpia.md`) — this keeps the assistant PHI path
  and portability dark.
- EU AI Act: not yet assessed (gap).
- The production database is shared with local development: scripts that
  write must be scoped (e.g. `scripts/docs/seed-demo.ts` touches only a
  practice named „Demo”).

## 10. Voice and tone

- A **calm, competent colleague**, physician to physician. No hype, no
  emoji, concrete numbers („2 minute pe notă”, not „mult mai rapid”).
- **Never anthropomorphise the AI**: „NeuralMed a pregătit schița”, not
  „NeuralMed crede”.
- Patient-facing bots always say they are automated and give the **112**
  escape for emergencies.
- App copy: Romanian, formal second person, short sentences, one action per
  sentence, no technical jargon (no "tier", "RLS"), the exact on-screen label
  for anything clickable, never describe what the app does not do. Full rules:
  `docs/documentatie-ghid-autor.md` § Language.
- Statuses and labels are Romanian product terms (glossary below); keep them
  consistent across calendar, Azi and docs.

## 11. Known gaps and open decisions

**Founder / legal gates:** TASK-029 Romanian STT benchmark; TASK-030 iPhone
capture test; DPIA and DPA counsel review; zero-retention verification with
AI vendors; EU AI Act assessment.

**Blocked / planned:** SIUI export (TASK-068); SIPE e-prescription; qualified
e-signature; CNAS statutory forms with series; vitals and investigation
writers.

**Product inconsistencies to resolve:**
- Marketing pricing and plan names ≠ billing code; marketing reporting page
  sells „Raportare CNAS / SIUI” with TODO copy; marketing uses „tu”.
- `README.md` status line was stale (fixed to point here).

**App issues found while writing the in-app docs (2026-10-19):**
- WhatsApp reconfirmation by reply is not wired (`reconfirmNextAppointment`
  unused) — only the Confirmă button confirms.
- A conversation handed off to staff stays frozen: the bot never answers it
  again and nothing in the app releases it; the hand-off task says
  „WhatsApp” even for phone calls.
- Staff bookings, moves and cancellations send the patient nothing.
- Program and visit types (and the questionnaire linked to a visit type) are
  editable only in the onboarding wizard.
- „Preiau actualizarea” fails for ordinary library updates; mandated updates
  need an admin click instead of applying automatically.
- Rapoarte is in the receptionist's menu but returns not-found;
  `/reports/dashboard` has no link.
- Azi says „Încheiat” where the calendar says „Finalizat”; platform
  Utilizatori shows statuses in English; „Descarcă CSV” export is disabled.

## 12. Glossary

| Romanian | Meaning | In code |
|---|---|---|
| Cabinet | A practice (tenant) | `practices`, `practiceId` |
| Medic / Asistent / Recepționer / Administrator | Roles | `clinicalRole`, `isAdmin` |
| Programare · Programat / Confirmat / Finalizat / Neprezentat / Anulat | Appointment and statuses | `appointments.status` booked / confirmed / completed / no_show / cancelled |
| Consultație / vizită | A visit | `tier2.visits` |
| Schiță | AI draft note awaiting review | `draft_ready` |
| Notă confirmată / semnată | The signed note | `confirmNoteForContext` |
| Fișa medicală | Patient's medical record | patient record tabs |
| Chestionar pre-consultație (Fișa preconsultație) | Pre-visit questionnaire | `previsit_intake` form kind |
| Propuneri de modificare | Patient-proposed record changes | `patient_proposed_update` |
| Formular / Șablon | Form / platform template | `form_templates`, `platform_form_templates` |
| Consimțământ | Consent | `consent` form kind |
| Scrisoare medicală (Anexa 43) | Discharge/medical letter, CNAS model | `doc_medical_letter` |
| Bilet / scrisoare de trimitere | Referral | `referral` |
| Rețetă | Prescription | prescription documents |
| Parafă / cod parafă | Physician's stamp code | `members.parafa` |
| CNAS / CAS | National / county health insurance house | `src/features/cnas` |
| SIUI / SIPE / PIAS | CNAS reporting / e-prescription / platform | planned integrations |
| Recepția AI / agentul telefonic | WhatsApp bot and AI phone line | `src/features/reception`, `src/features/voice` |
| Tabletă la recepție | Kiosk | `src/features/kiosk` |
| Documentație | In-app docs | `content/docs` |

## 13. Sources

Vision and strategy: `docs/VISION.md`, `docs/product-vision.md`,
`docs/product-roadmap.md`. Requirements: `docs/prd.md` (RO, detailed),
`docs/prd-en.md`, `docs/functional-spec-en.md`, `docs/process-flows-en.md`,
`docs/customer-journey-en.md`. Architecture: `docs/technical-architecture-en.md`.
Decisions: `docs/decisions/`. Compliance: `docs/compliance/`. Clinical:
`docs/clinical/`. Documents: `docs/neuralmed-medical-documents.md`. Reception:
`docs/neuralmed-reception-flow.md`, `docs/reception-agent-setup-and-test.md`.
User documentation: `content/docs/` (rendered at `/documentatie`). Design:
`DESIGN.md`.
