# Vision — NeuralMed

> Captured by the Product Planner skill. This file is the source of truth for
> generating product-vision.md, prd.md, and product-roadmap.md. Edit it directly
> and re-run the Product Planner to regenerate downstream documents.
>
> Source material: the founder's pre-existing planning documents in
> `~/Desktop/medical-platform/` (prd-en.md, technical-architecture-en.md,
> process-flows-en.md, customer-journey-en.md, reports-and-notifications-en.md,
> business-plan-en.md, marketing-plan-en.md). Where this file and those documents
> conflict, those documents win on domain detail; this file wins on intake answers.
>
> Deliberate change vs. the source documents (founder decision, 2026-07-03): the
> "upload form → AI field mapping → one-time confirmation" onboarding step is
> superseded by the drag-and-drop form builder described below. Upload remains the
> fast path (AI generates a draft form in the builder), but forms are first-class,
> versioned, editable objects — and extraction prompts derive from them dynamically.

**Created:** 2026-07-03
**Updated:** 2026-07-03

## Founder

- **Name:** Sorin Cristescu
- **Expertise:** Software engineer with healthcare connections
- **Background:** Software engineer who has done extensive first-hand market research with Romanian physicians — including structured discovery conversations with a pilot cardiology practice (discussion questionnaire and presentation deck already built and tested). Can build the core product himself in Year 1 and has the warm network needed for founder-led pilot recruitment.

## Purpose

- **Who you help:** Small owner-led medical clinics in Romania (initially Bucharest) — from solo practices to clinics of 2–6 physicians, typically owned by one physician who is also the buyer and admin, seeing 15–40 patients/day/doctor, with an assistant and no in-house IT. The owner-physician subscribes and invites each doctor to onboard.
- **Problem you solve:** Practices lose hours every week to manual clinical documentation (5–10 min/patient, often finished at home), missed reception calls during consultations, chronic patients falling through the cracks for periodic check-ups, and repetitive paperwork (referral letters, CNAS/SIUI reporting). Existing Romanian software (MedSoft, Charisma, BizMedica) solves only billing/admin; international AI scribes (Abridge, Nabla, Heidi) are English-first with no CNAS integration and no GDPR-native architecture.
- **Desired transformation:** From "I finish my notes at home in the evening and hope no chronic patient slips through" to "documentation is a quick confirmation between patients, no call goes unanswered, no recall is forgotten — I leave at a normal hour."
- **Why you:** Engineer who can build the technically hard parts (PHI redaction pipeline, two-tier data isolation, Romanian-language AI) combined with direct access to the buyer through healthcare connections — the discovery tooling is already built and validated in real conversations with a cardiology practice.

## Product

- **Name:** NeuralMed
- **One-liner:** NeuralMed automates the work around the medical act — reception, clinical documentation, patient follow-up, and CNAS billing — without ever automating the clinical decision itself.
- **How it works:** At onboarding, the owner-physician (as clinic admin) sets up the clinic and invites each doctor; every doctor onboards their own specialty, working hours, and forms. The practice uploads its existing forms — the AI converts them into draft forms inside a drag-and-drop form builder, where each physician adjusts and confirms them (or builds from specialty starter templates). Every labeled, typed field in those forms becomes part of the practice's extraction contract: the AI Scribe's prompts are generated dynamically from the form schema, so each practice's scribe extracts exactly the fields it defined. Patients book via a WhatsApp chatbot (with an AI phone fallback when reception doesn't answer) and fill the practice-built pre-visit form at home. During the consultation, the AI Scribe records audio (with displayed consent); after the visit, transcription, PHI redaction, and schema-driven extraction run in the background. The physician reviews and confirms the generated note per field — nothing enters the record without an explicit click. Confirmed visits automatically feed follow-up messages, chronic-patient recall, invoices, and CNAS/SIUI reporting.
- **Key capabilities:**
  - Drag-and-drop form builder with safety-typed fields (ICD-10 autocomplete-only, medication with per-line confirmation, red-flag escalation fields) covering all practice forms — note templates, pre-visit intake, follow-up questions, and consent/admin documents (vetted legal base templates); schemas are versioned, and AI extraction prompts are generated dynamically from them
  - AI reception: WhatsApp booking chatbot + AI phone fallback on no-answer, with deterministic-rule urgency triage
  - AI Scribe: Romanian clinical documentation — audio → transcription → PHI redaction gate → extraction driven by the practice's form schema → mandatory physician confirmation
  - Patient communication loop: pre-visit intake, post-visit plain-language summaries, follow-up with AI-classified responses (conditional escalation), and chronic-patient recall
  - Billing and CNAS/SIUI reporting generated from confirmed visits, human-validated before export
- **Platform:** web
- **Market differentiation:** The only product on the Romanian market combining a complete AI scribe with CNAS/SIUI integration and a GDPR-native two-tier architecture, in Romanian. The form builder makes it self-serve across specialties: form schema = extraction contract, so a cardiology practice and a dermatology practice run different clinical templates on the same codebase with zero per-practice engineering. Human-in-the-loop calibrated to risk at ~19 decision points — safety rules travel with field types, so practices cannot build an unsafe form. Regulatory tailwind: online scheduling becomes mandatory for CNAS providers in Q4 2026.
- **Magic moment:** The physician confirms their first AI-generated note draft with barely any edits — and after the first weeks realizes they've left the practice at a normal hour three days in a row.

## Audience

- **Primary user & buyer:** The **owner-physician** — owns a solo practice or a 2–6 doctor clinic, is simultaneously buyer, clinic admin, and a practicing doctor, so the purchase stays a fast single decision (no committee), more sensitive to time saved than price, cautious about AI in a clinical context; trust is earned through demonstration, not claims. As admin, they subscribe and invite each doctor to onboard. Initial beachhead: owner-led clinics in specialties with chronic patients (cardiology, diabetes/endocrinology, internal medicine).
- **Secondary users:**
  - Assistant / reception — manages phone, scheduling, some documentation; the platform shifts their role toward patient interaction, it doesn't eliminate it
  - The patient (end user, non-buyer) — interacts via WhatsApp, phone, or portal; their experience determines the practice's retention
- **Current alternatives:** Romanian practice-management software (MedSoft, Charisma, BizMedica, Evolvo, Zarina) for admin/billing; paper agendas and memory for recall; manual evening documentation; international AI scribes are not viable (English-first, no CNAS, GDPR bolted on).
- **Frustrations:** Existing software only solves billing — "digitalization" promises that don't touch documentation time; no local product does AI-assisted clinical documentation; nothing systematically tracks chronic patients; the phone rings during consultations and every missed call is a missed appointment.

## Business

- **Revenue model:** per-clinic subscription + per-onboarded-doctor seats
- **90-day goal:** 3–5 pilot practices onboarded in Bucharest via founder-led discovery (tooling already built), STT accuracy validated on real Romanian consultations, first scribe drafts confirmed in production.
- **6-month vision:** 15 active paying clinics (Year 1 target; solo practices + owner-led 2–6 doctor clinics), the majority of *invited* physicians active weekly (not just owners), first structured 30/90-day feedback collected, first case-study references published with clinic consent, pilot-to-paying conversion validated.
- **Constraints:** ~1.5 FTE in Year 1 (founder-led engineering + sales); pre-seed capital requirement €200–250k covering burn until Year 3 breakeven; blocking technical risks — STT accuracy on Romanian medical terminology (untested publicly), SIUI API availability (CNAS-controlled), PWA audio-capture reliability on iOS.
- **Go-to-market:** Founder-led direct sales for the pilot; physician-to-physician referral as the dominant channel; secondary: physician-targeted SEO content, specialty conferences (cardiology, internal medicine), professional association partnerships. Explicitly no generic paid advertising in Years 1–2. Pricing (per clinic): Starter €149 / Professional €349 / Premium €599 per month — the base tier includes the owner-physician's seat, and each additional onboarded physician adds a per-seat fee at the clinic's tier (placeholder: +€99 / +€199 / +€299 per additional doctor/month, founder to finalize). Assistants/admin-only members are not billed; seat expansion inside a clinic is an in-account upsell, not a new sale.

## Brand Voice

- **Personality:** The calm, competent colleague — speaks physician-to-physician, plain and direct, zero AI hype. Leads with time saved and control retained, never with technology for its own sake.
- **Tone of voice:** Plain, concrete, respectful of clinical authority. Core message: "Less time on documentation. More time with the patient." Always explicit about what NeuralMed is NOT (a diagnostic tool, a replacement for judgment) before what it is. Example objection response: "The AI doesn't generate a diagnosis — it drafts the note from what was said. You confirm, you decide, you sign, same as now." Example patient-facing transparency: "You've reached Practice X — you're speaking with an automated assistant."

> Visual identity (mood, anti-patterns, design tokens) is deliberately not
> captured here — it lives in docs/design.md, generated by the Design System
> skill from image references.

## Tech Stack

- **App type:** web
- **Frontend:** Next.js (App Router) as a PWA — web client with mobile feel, no app store required; Capacitor thin shell as fallback for the scribe audio-capture flow if iOS PWA testing fails
- **Backend:** Next.js Server Actions (orchestration) + Inngest for async jobs/cron — scribe processing, reminders, recall, reports; anything touching the PHI gate runs async, never inside an HTTP request
- **Database:** Supabase (Postgres) — two-tier model: `tier1` schema (operational, non-PHI) and `tier2` schema (PHI, RLS + separate Postgres roles) so isolation fails at the database level, not just the app level
- **Auth:** Clerk (Organizations) — clinic multi-tenancy with physician/assistant/admin roles; the owner-physician holds admin+physician and invites each doctor (Clerk org invitations); patients use passwordless magic link or Google OAuth
- **Payments:** Stripe — per-clinic subscription for the three tiers plus a per-seat quantity that tracks onboarded physicians beyond the owner (suggested default; the founder's documents specify subscription billing but no provider)
- **Analytics:** PostHog (EU cloud) — product analytics with EU data residency, consistent with GDPR-native positioning
- **Email:** Resend — transactional email (team invites, admin billing notifications); patient communication goes through WhatsApp/Twilio, not email
- **Error tracking:** Sentry — non-negotiable for a system used mid-consultation; outage must never block manual backup documentation

Additional AI/comms services (fixed by the founder's technical architecture): Claude (Sonnet 5 / Haiku 4.5, complexity routing) for extraction/generation/redaction/chat; Deepgram Nova-3 (batch STT) and Deepgram Flux (streaming STT); ElevenLabs (TTS, Romanian); Twilio (WhatsApp BSP + Voice); spaCy `ro_core_news` + Claude Haiku 4.5 hybrid PHI redaction; Vercel hosting.

## Tooling

- **Coding agent:** Claude Code
