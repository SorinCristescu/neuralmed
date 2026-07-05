# PRD — AI Platform for Medical Practices

**Status**: Draft for validation with pilot practices
**Initial target market**: small independent medical practices and clinics, Bucharest, national expansion from Year 2

---

## 1. Vision

A small medical practice in Romania loses hours every week to manual documentation, reception calls, and tracking chronic patients — administrative work that requires no medical judgment but consumes the time that should go to the patient. The platform automates the work around the medical act, without ever automating the clinical decision itself.

**What we are not**: a diagnostic or clinical decision-support tool. The AI generates drafts, redacts, routes — the physician confirms, decides, signs.

---

## 2. The problem

From market research and direct conversations with physicians (cardiology, private practice):

- **Documentation** — 5-10 minutes per patient, often finished at home in the evening
- **Chronic patients falling through the cracks** — without a dedicated system, tracking periodic check-ups (INR, cardiac monitoring, diabetes) depends on memory or a paper agenda
- **Reception** — the phone rings during consultations; every missed call is a missed appointment
- **Drug interactions** — elevated risk in patients on multiple simultaneous treatments, with no systematic cross-check
- **Referral letters** — repetitive, manual drafting

The existing Romanian market (MedSoft, Charisma, BizMedica, Evolvo, Zarina) solves the administrative layer (scheduling, billing, CNAS/SIUI reporting), but none of them do AI-assisted clinical documentation. The international AI scribe market (Abridge, Nabla, Heidi) solves documentation but in English, without CNAS/SIUI integration, without GDPR compliance native to the Romanian market.

**The gap**: no product combines a complete AI scribe with local PHI redaction processing and CNAS integration, in Romanian.

---

## 3. Users and personas

### 3.1 The owner-physician (buyer + admin + primary user)
Owns a solo practice or a small clinic of 2–6 doctors (in Romania, small clinics are typically owned by one physician). Simultaneously the buyer, the clinic admin, and a practicing doctor — so purchasing stays a fast single decision (not a committee), more sensitive to time saved than to price, cautious about AI in a clinical context; trust is earned through demonstration, not claims. As admin, subscribes and **invites each doctor to onboard** (specialty, working hours, forms). RBAC keeps clinical data scoped to each treating physician — even the owner-admin does not see colleagues' clinical content.

### 3.2 The invited physician (primary user, non-buyer)
A doctor invited by the clinic owner. Onboards their own specialty, availability, and forms; owns their patients and clinical content exclusively (no colleague, including the owner, sees it). Their weekly scribe use is what makes each paid seat stick.

### 3.3 The assistant / reception (secondary user)
Manages the phone, scheduling across all the clinic's physicians, sometimes manual documentation. The platform changes their role (less repetitive writing, more patient interaction), not eliminates it. Sees scheduling existence across doctors, never clinical content.

### 3.4 The patient (end user, non-buyer)
Interacts via WhatsApp, phone, or a pre-visit form. Doesn't pay, but their experience (friction at booking, clarity of the post-visit summary) determines the practice's retention.

---

## 4. Goals and success metrics

| Goal | Metric | Year 1 target |
|---|---|---|
| Adoption | Active paying practices | 15 (Bucharest pilot) |
| Retention | Annual churn | <10% |
| Demonstrated value | Documentation time per visit | ≥50% reduction vs. baseline |
| Safety | Drafts confirmed without major edits | >70% (signal of extraction quality) |
| Phone channel adoption | % of calls handled by AI vs. fully missed | Reduce missed calls to <5% |

---

## 5. Scope — v1 (MVP)

All modules below respect the invariant from `technical-architecture-en.md`: no PHI to an external LLM unfiltered, no save without human confirmation.

### 5.1 Reception & scheduling
WhatsApp chatbot + AI phone fallback (conditional call forwarding on no-answer, no number porting). Deterministic-rule urgency triage, not free-form interpretation. *Full detail: process-flows-en.md §2, §5.1-5.2.*

### 5.2 Pre-visit intake
Structured form, dynamically generated based on the visit reason. Structured data (checkbox/scale), no free-form AI interpretation of symptoms.

### 5.3 AI Scribe (clinical documentation)
Audio capture → batch transcription → PHI redaction gate → template-driven extraction per practice → mandatory review and confirmation. Deliberately added friction on dosage/prescriptions; ICD-10 codes strictly from autocomplete, never freely generated.

### 5.4 Post-visit communication
Follow-up via template, physician-triggered, automated execution. Response collection with AI classification (stable / needs attention / urgent) — conditional escalation, never automated clinical decision.

### 5.5 Billing & CNAS/SIUI reporting
Automatic generation from confirmed visits, codes validated by a human before export.

### 5.6 Internal administration
Aggregate reports, non-PHI, from already-confirmed data.

---

## 6. Scope — v2 (post-MVP validation)

- **Pre-visit brief** — recap from already-confirmed notes
- **Referral letter generator** — draft from confirmed note, mandatory review
- **Inactive patient recall** — time-based trigger, template
- **Live voice rescheduling in the practice** — full voice pipeline (streaming STT + function calling + TTS)
- **Billing code optimization** — alert only, never automatic completion
- **Practice dashboard** — revenue, no-show rate, trends
- **Lab result notifications** — automatic availability notice, interpretation strictly by the physician
- ⚠️ **Clinical decision support** (drug interactions) — strictly a safety alert, late roadmap, possibly requiring explicit legal review before implementation
- ⚠️ **Personalized treatment reminders** — strictly following the physician-confirmed plan

---

## 7. Non-functional requirements

### 7.1 Legal / compliance
GDPR Art. 9 (health data), Law 190/2018, ANSPDCP Decision 174/2018, Law 95/2006 (medical record), Law 46/2003 (consent, including audio recording), CNAS framework contract. Mandatory online scheduling for CNAS providers starting Q4 2026 (PIAS portal, PNRR-funded) — makes module 5.1 a compliance requirement, not just added value.

### 7.2 Performance
Synchronous extraction (reception chat) under 3 perceived seconds. Async scribe processing, no hard limit (the user doesn't wait), but target under 2 minutes from visit close to draft availability.

### 7.3 Security & isolation
Tier 1/Tier 2 separation via schema + Postgres roles, not just RLS. Each practice fully isolated — a code bug must not be able to leak data between practices, verified through automated isolation tests, not just by design.

### 7.4 Availability
System used during consultations — an outage during a visit must not block the physician from manual backup documentation (fallback to local notes if the service is unavailable).

---

## 8. Explicitly out of scope

- AI-generated diagnosis or treatment recommendation
- Automatic prescribing without explicit, per-line confirmation
- Interpretation of medical results sent directly to the patient without passing through the physician
- Support for hospitals or large clinics with in-house IT departments (target remains small/medium independent practices)
- Integration with other Romanian EHRs in v1 (possible on the roadmap if pilot practices explicitly request data migration)

---

## 9. Dependencies and open risks

Fully detailed in `technical-architecture-en.md` §5. Most relevant for scope/timeline:
- STT accuracy on Romanian medical terminology — untested publicly, blocking for a firm commitment on the AI Scribe launch date
- Official SIUI API — external dependency (CNAS), no control over the timeline
- PWA reliability on iOS for continuous audio capture — may require a pivot to Capacitor, impacting effort estimates

---

## 10. High-level roadmap

| Phase | Content | Reference |
|---|---|---|
| Year 1 | MVP (§5), 15-practice pilot in Bucharest | business-plan-en.md §4 |
| Year 2 | Scale in Bucharest + major cities, first v2 modules | business-plan-en.md §4 |
| Year 3 | National coverage, EBITDA breakeven | business-plan-en.md §4 |
| Year 4-5 | Scale, explore EU expansion (GDPR-native positioning applies directly) | business-plan-en.md §4 |
