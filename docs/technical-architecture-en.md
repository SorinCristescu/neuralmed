# Technical Architecture

> Final stack, chosen among the options evaluated during the technical decision phase. This document is the technical reference for the PRD, not a rehash of the discussion — for full justifications on each choice, see the decision history.

---

## 1. Final stack

| Category | Choice | Role |
|---|---|---|
| Frontend / PWA | **Next.js** (App Router) | Web client + mobile feel, no app store required |
| Auth & RBAC | **Clerk** (Organizations) | Practice multi-tenancy, physician/assistant/admin roles |
| Database | **Supabase** (Postgres) | Tier 1 + Tier 2, RLS + Postgres roles for isolation |
| Async jobs / cron | **Inngest** | Reminders, scribe processing, recall, reports |
| LLM | **Claude** (Sonnet 5 / Haiku 4.5, complexity routing) | Extraction, note generation, redaction, chat |
| STT batch (scribe) | **Deepgram** (Nova-3), migrate to self-hosted at scale | Visit transcription |
| STT streaming (voice) | **Deepgram Flux** | Voice agents (phone + in-office) |
| TTS | **ElevenLabs** | Natural voice response, Romanian support |
| WhatsApp (BSP) | **Twilio** | Text reception, reminders, follow-up |
| Telephony | **Twilio Voice** | AI fallback for unanswered calls |
| Hosting | **Vercel** | Next.js deployment, edge functions |
| PHI redaction | **spaCy (`ro_core_news`) + Claude Haiku 4.5** (hybrid) | First local pass, second pass for ambiguous cases |

**Cross-cutting principle**: a single telephony provider (Twilio for WhatsApp + Voice) to reduce operational complexity; a single LLM provider (Claude) for consistent quality already validated on Romanian throughout the entire design process.

---

## 2. The two-tier data model

The central invariant of the entire architecture: **no identifiable patient data (PHI) reaches an external LLM without passing through a redaction gate**, and **no AI-generated output is saved without explicit physician confirmation**.

### 2.1 Physical separation via schema + Postgres roles, not just RLS

```
Supabase (Postgres)
├── schema tier1  — operational, non-PHI
│   └── role: tier1_worker (GRANT only on tier1 schema)
└── schema tier2  — PHI, RLS enabled, scoped to practice_id/patient_id
    └── role: tier2_worker (isolated, most carefully reviewed code)
```

Separation by Postgres role (not just RLS policy) means a mistaken query against `tier2` through the `tier1_worker` role fails at the database level, not just the application level — additional protection, including against misuse of a `service_role` key that bypasses RLS.

| Tier | Content | External LLM access |
|---|---|---|
| **Tier 1** | Practice protocols, schedule, prices, templates, calendar, FAQ | Direct, no redaction |
| **Tier 2** | Name, national ID (CNP), diagnosis, treatment, medical history | Only after the redaction gate |

### 2.2 PHI minimization gate

Regex for fixed patterns (CNP — verifiable via checksum, phone number) + spaCy `ro_core_news` for proper names in free-text context, as a first local filter (zero marginal cost, zero data sent to third parties). For ambiguous cases remaining after the local filter, a second pass with Claude Haiku 4.5 — negligible marginal cost, superior contextual accuracy on ambiguities ("Popescu" as a name vs. a generic reference).

### 2.3 Human confirmation loop

No AI-generated field (clinical note, suggested diagnosis, prescription) becomes part of the official record without an explicit physician click. Fully detailed, with all ~19 decision points classified, in the Human-in-the-Loop matrix in the process document.

---

## 3. Application architecture

### 3.1 Layers

```
Client (PWA, Next.js) + Clerk
        ↓
Server Actions (orchestration)
        ↓
    ┌───┴───┐
AI Agents      Inngest
(synchronous)  (async / cron)
    └───┬───┘
        ↓
Supabase (Tier 1 / Tier 2)
```

**Synchronous flow** (AI Agents): the user waits for a response — reception chat, live extraction for review. Claude called directly from a Server Action, latency in seconds.

**Asynchronous flow** (Inngest): no one is watching the screen — transcription (30-90s per visit), scheduled reminders, recall, reports. Anything touching the PHI gate + clinical note extraction must go through Inngest, never synchronously within an HTTP request.

### 3.2 Inngest job inventory

| Job | Type | Trigger | What it does |
|---|---|---|---|
| `reminder-t24` / `reminder-t2` | Cron | Time window before visit | WhatsApp confirmation/reminder |
| `process-visit-recording` | Event-driven | Physician marks visit as ended | STT → PHI gate → extraction → draft |
| `recall-inactive-patients` | Cron | Weekly | Identifies patients past their check-up date |
| `monthly-report` | Cron | First of the month | Aggregate report, Tier 1 only |
| `siui-export` | Cron | CNAS calendar | Export confirmed invoices |
| `retry-failed-notifications` | Event-driven | Delivery failure | Exponential backoff |

### 3.3 PWA — capabilities and limitations

Functional on iOS including in the EU (Apple reversed the 2024 restriction after pressure from the European Commission; starting with iOS 26, any site added to the home screen defaults to opening as a standalone web app).

**Real limitations**: no robust background sync, storage eviction after prolonged inactivity, camera/microphone permissions requested per session. Specific risk for continuous audio capture in AI Scribe — requires explicit testing under interruptions (incoming call, screen lock) before relying on reliability in production. Fallback if tests show problems: a thin native shell (Capacitor) for this flow only, the rest of the app remains PWA.

### 3.4 Reception — three channels, one logic

```
WhatsApp (text) ──┐
                   ├──→ AI Agent (function calling) ──→ Supabase Tier 1 (calendar)
Phone ─────────────┘         ↑
(fallback, N rings)           │
                    Live voice agent (in-office)
```

Phone works through **conditional call forwarding on no-answer**, configured at the telecom carrier level (no number porting) → Twilio Voice takes over only if reception doesn't answer. The human has structural priority; the AI is a fallback, not the default channel. All three channels (WhatsApp, phone, live-voice-in-office) reuse the same calendar function-calling agent — there is no triplicate implementation.

**Multi-physician clinics**: the shared agent is clinic-wide. It maps the visit reason to a visit type / specialty, resolves eligible physicians (`members.specialty = visit_types.specialty`, via `listProviders`), and books either a patient-named doctor or the earliest slot across all matching doctors ("any available"). Availability is generated per physician from `member_availability`/`member_time_off`, not a practice-wide grid; the per-`physician_id` exclusion constraint prevents double-booking each doctor independently. This clinic-wide reception agent is distinct from the doctor-facing assistant (`assistant-spec-en.md`), which is scoped to a single physician's own data.

---

## 4. Marginal costs (architectural validation)

API/infra cost per visit, on the chosen stack:

| Component | Cost/visit |
|---|---|
| Transcription (Deepgram batch) | $0.04–0.12 |
| LLM extraction (Claude, Haiku/Sonnet routing) | $0.01–0.02 |
| WhatsApp reminders (2×) | $0.02–0.06 |
| Storage/billing | <$0.01 |
| **Total marginal** | **~$0.10–0.20** |

At an 82% gross margin (confirmed in the financial model), the marginal cost per visit stays under 1% of monthly ARPU even at the minimum volume per practice — the architecture carries no risk of negative unit economics at scale.

---

## 5. What isn't validated yet (open technical risks)

- STT accuracy (batch and streaming) on Romanian medical terminology — no public benchmark exists, requires direct testing on a real sample
- Reliability of continuous audio capture in a PWA on iOS under interruptions — requires testing before ruling out the Capacitor option
- Availability of an official SIUI API for direct integration — the PIAS portal (CNAS) is still under development, requirements for third-party providers aren't public yet
- Native Romanian support for Microsoft Presidio (evaluated, rejected in favor of spaCy + Haiku) — worth revisiting if model updates appear
