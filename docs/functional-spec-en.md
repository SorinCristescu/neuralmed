# AI Platform for Medical Practices — Functional Specification

> Working document. Compiles the features, legal restrictions, and technical stack discussed for an AI automation platform targeting small medical practices and independent clinics in Romania.

---

## 1. Core architectural principle

All modules below respect a single invariant: **no identifiable patient data (PHI) reaches an external LLM without passing through a redaction gate**, and **no AI-generated output is saved to the patient record without explicit physician confirmation**.

### 1.1 Two-tier data model

| Tier | Content | Storage | External LLM access |
|---|---|---|---|
| **Tier 1 — Operational** | Practice protocols, schedule, prices, form templates, FAQ, scheduling rules | Supabase (EU) | Direct, no redaction |
| **Tier 2 — PHI** | Name, national ID (CNP), diagnosis, treatment, medical history | Supabase (EU), RLS enabled | Only after the redaction gate |

### 1.2 PHI minimization gate

Mandatory component, not optional. Any text reaching an external LLM (Claude, GPT, etc.) first passes through a redaction step — removing names, national ID, address, other identifiers — using regex for fixed patterns (national ID, phone) and an NER model for proper names in free-text context.

### 1.3 Human confirmation loop

No AI-generated field (clinical note, suggested diagnosis, prescription) becomes part of the official patient record without an explicit confirmation click from the physician. This is a legal invariant, not just a UX one — responsibility for the medical act remains entirely with the signing physician.

### 1.4 Per-practice configurability

Each practice has its own `PracticeTemplate`, defining whether documentation uses fixed structured fields, free-form narrative notes, or a hybrid — plus the exact field mapping from the practice's own form. Onboarding a new practice consists of uploading the existing form (PDF/Word), an automatic mapping proposal, and one-time physician confirmation.

---

## 2. Module: Reception & scheduling

### Description
A conversational agent across two channels — WhatsApp and phone — that handles bookings, rescheduling, and cancellations, answers FAQs (hours, prices, procedure prep), and sends automated reminders. The phone channel operates as an **automatic fallback**: it picks up the call only if reception doesn't answer within a configurable interval, it does not implicitly replace human staff.

### Flow — WhatsApp channel
1. Patient initiates a conversation (WhatsApp)
2. The agent extracts: visit reason, urgency, new/existing patient, **and any doctor preference (a named physician vs. "any available")**
3. **Deterministic-rule triage, not free-form LLM interpretation** — urgency keywords (chest pain, breathing difficulty) trigger an immediate redirect to emergency services or a human line, not automatic booking
4. **Doctor resolution (multi-physician clinics)** — the reason maps to a visit type / specialty; the agent lists eligible physicians (those whose specialty matches). If the patient named a doctor, availability is restricted to them; otherwise the clinic is searched as a whole and the earliest matching slot is offered, honoring any date/time preference. A single-doctor practice collapses to the trivial case.
5. Slot allocation based on typical duration for the reason (initial consult vs. follow-up), computed against **each eligible doctor's own working hours** (not a practice-wide grid)
6. Confirmation + T-24h and T-2h reminders via WhatsApp

### Flow — phone channel (AI fallback)
1. The call comes in on the **practice's existing number** — no porting required
2. **Conditional call forwarding on no-answer**, configured at the telecom carrier level (Vodafone/Orange/Digi), active only if reception doesn't answer within a configurable number of rings per practice
3. The forwarded call reaches a dedicated Twilio Voice number, where the AI voice agent takes over
4. The agent explicitly identifies itself as an automated system, then follows the same deterministic triage + slot allocation as WhatsApp, via calendar function calling
5. Outside the practice's business hours, the call is routed directly to AI, without attempting reception first

**Architectural reuse**: the voice pipeline (streaming STT → function-calling agent → TTS) is identical to the one used for live in-office rescheduling (§10.1, v2) — the only difference is audio transport (Twilio phone stream vs. local microphone). No second agent is built.

### Legal restrictions
- Data collection at this stage must be minimized to strictly operational needs (name, general reason) — any extended clinical detail stays within the structured form in module 3, not in free conversation
- Starting Q4 2026, online scheduling becomes **mandatory** for all CNAS-contracted providers, as part of the PIAS portal funded through PNRR — this module is no longer optional for CNAS-contracted practices
- Explicit GDPR consent for processing contact data through an automated channel
- **The phone voice agent must explicitly identify itself as an automated system** at the start of the call, before any other interaction — mandatory, not optional

### Value for the physician
- Eliminates missed calls during peak hours (reception can't simultaneously handle the phone, the patient at the desk, and the schedule)
- Reduces no-shows through reminders with confirm/reschedule in a single reply
- Bookings possible 24/7, including outside business hours
- **Covers patients who prefer the phone over messaging** (common among older patients) without requiring staff to be available around the clock — a fallback, not a replacement

### Tech stack for Romanian
- **WhatsApp channel**: WhatsApp Business API via a BSP (360dialog, Twilio) — check the rate specific to the Romanian market (the "higher utility/authentication rate" category as of July 2026)
- **Phone channel**: conditional call forwarding on no-answer at the carrier level (no number porting) → Twilio Voice for the leg picked up by AI
- **Phone STT**: streaming, not batch (unlike scribe, §4) — Deepgram Flux or equivalent, explicitly tested on Romanian before production
- **TTS**: a provider with a natural Romanian voice — to be evaluated before final selection
- **NLU/intent extraction**: Claude Haiku 4.5 — capable enough for intent and entity extraction in Romanian, low cost for a high volume of short conversations
- **Calendar**: Cal.com or Google Calendar API integration — single source of availability for both channels
- **Conversation orchestration**: Vercel AI SDK or LangGraph, with hardcoded triage rules (not left to the LLM's discretion)

---

## 3. Module: Pre-visit intake

### Description
A structured form, sent to the patient before the visit, dynamically adapted to the booking reason.

### Flow
1. Based on the visit reason entered at booking, the LLM proposes a relevant set of questions (checkboxes, scales, numeric fields)
2. The patient fills it out at home
3. Responses reach the physician in structured form before the consultation

### Legal restrictions
- Health data is a special category under GDPR Art. 9 — requires an explicit legal basis (informed consent) distinct from general data-processing consent
- Processing stays strictly on structured data (checkbox/scale), not free-form AI interpretation of symptoms — an LLM that "interprets" a symptom freely entered by the patient before the visit risks generating false reassurance or unwarranted alarm, without clinical oversight

### Value for the physician
- The physician arrives at the consultation with context already structured, reducing intake time
- Consistent, comparable data from one visit to the next

### Tech stack for Romanian
- LLM for dynamic questionnaire generation (Claude Haiku 4.5, prompt with a glossary of common Romanian visit reasons)
- Supabase storage with RLS (Row Level Security) per patient/practice

---

## 4. Module: AI Scribe (clinical documentation)

The most valuable module, and the one with the highest legal/clinical sensitivity.

### Description
Replaces the documentation function (diagnosis, treatment, physical exam) currently performed manually by an assistant during or immediately after the visit.

### Flow
1. **Capture** — ambient audio recording during the visit, with explicit consent visibly displayed to the patient
2. **Batch transcription** (not streaming/live) — at the end of the visit, not during it; batch delivers better accuracy because the model processes the full context at once
3. **PHI redaction gate** — name, national ID, other identifiers removed before the transcript reaches any external LLM
4. **Template-driven extraction** — the prompt is built dynamically from the practice's `PracticeTemplate`; for practices with a fixed form, extraction targets exact fields; for free-note practices, generation of a narrative SOAP-style note
5. **Review & confirmation** — the draft appears to the physician between patients or at the end of the day, with a visual highlight on every AI-generated field; **no field is saved without an explicit click**

### Special case: prescription and dosage
The most sensitive point in the entire system. A transcription error in dosage isn't a documentation error — it's a patient safety risk.

- Dosage/quantity fields get extra friction: a separate, explicit confirmation per prescription line, not a single "confirm all"
- Automatic cross-check of the extracted dosage against the ANM (Romanian National Agency for Medicines) nomenclature — flags if the dosage is unusual for that medication
- ICD-10 diagnostic codes remain strictly an autocomplete suggestion from the official nomenclature, **never free text generated directly by AI into the code field** — reduces the risk of a coding error affecting CNAS reimbursement

### Legal restrictions
- Law 46/2003 (patient rights) — explicit informed consent for audio recording of the consultation
- Law 95/2006 — obligations regarding the content and retention of the medical record
- GDPR Art. 9 — health data, special category; Law 190/2018 and ANSPDCP Decision 174/2018 for local implementation
- The medical act and legal responsibility remain exclusively with the physician who signs the note — the AI is a documentation-assistance tool, it cannot be cited as the source of a clinical decision
- No prescription can be transmitted to a pharmacy/e-prescription system without the physician's electronic signature on the final prescription

### Value for the physician
- Eliminates the need for staff dedicated solely to writing during the consultation
- Reduces documentation time per visit by minutes, not seconds — a benchmark from the US market: reductions of 13-16 minutes in total time spent on documentation per visit, with a measurable impact on burnout
- Reduces manual transcription errors made under time pressure

### Tech stack for Romanian
- **Transcription (STT)**: priority for models with proven Romanian support:
  - **NVIDIA Parakeet-TDT** — extended to 25 EU languages including Romanian, the strongest open-source self-hostable model available for European languages; a good option if you want 100% local processing (a pattern similar to AIScribe.ro)
  - **Whisper large-v3** (self-hosted or via Deepgram Whisper Cloud) — 99 languages, reasonable Romanian support, though not the fastest for streaming (irrelevant here, since we use batch)
  - Explicitly verify accuracy on Romanian medical terminology before choosing — published WER is usually on English, not Romanian with clinical jargon
- **Extraction/note generation**: Claude Sonnet 5 for complex cases (multi-problem visits, clinical reasoning), Claude Haiku 4.5 for simple field extraction — complexity-based routing reduces cost without sacrificing quality where it isn't needed
- **PHI redaction (Romanian NER)**: spaCy `ro_core_news` model for proper names, combined with regex for fixed patterns (national ID, phone — the Romanian CNP has an algorithmically verifiable checksum)
- **Medication nomenclature**: integration with the public ANM database for dosage cross-checking
- **ICD-10 codes**: official Romanian nomenclature (the CNAS-used variant), autocomplete, never free generation

---

## 5. Module: Post-visit communication

### Description
Automated follow-up with generic, non-clinical content — how the patient is feeling, whether they followed the treatment, check-up reminders.

### Flow
1. Automatic trigger N days after the visit (configurable by visit type)
2. Template message (not free generation) via WhatsApp
3. Escalation to the physician if the patient's response indicates a problem

### Legal restrictions
- Any personalized clinical content (treatment advice, symptom interpretation) freely generated by AI and sent directly to the patient risks being classified as unauthorized medical practice if it doesn't pass through human validation
- Messages remain templates pre-approved by the physician, not free AI generation per patient

### Value for the physician
- Better retention and treatment adherence
- Early signal if a patient has a post-visit problem, with no active effort from the practice

### Tech stack for Romanian
- WhatsApp Business API, "utility" message category (not marketing — lower rate and more permissive content rules for transactional follow-up)
- Pre-approved templates, populated with variables (not free text generated by an LLM per message)

---

## 6. Module: Billing & CNAS/SIUI reporting

### Description
Automatic invoice generation from confirmed visits and export in the format required by SIUI/CNAS for contracted practices.

### Flow
1. At visit completion (note confirmed by the physician), the invoice is generated automatically
2. Procedure/diagnosis codes suggested from the confirmed SOAP note
3. Periodic export to SIUI per the CNAS contracting calendar
4. Payment reconciliation

### Legal restrictions
- Law 95/2006 and the annual CNAS framework contract regulate the reporting format and deadlines
- Automatically generated coding (ICD-10, procedures) must be validated by a human before submission — a coding error directly affects reimbursement and could be classified as erroneous reporting to a public institution
- The national ID and other identification data used in CNAS reporting stay strictly within Tier 2, never transiting the gate to an external LLM in plain form

### Value for the physician
- Reduces administrative time spent on billing and reporting
- Reduces the reimbursement rejection rate caused by coding errors

### Tech stack for Romanian
- Integration with SIUI export formats (if a public API exists; otherwise generation of files in the accepted format)
- Invoice PDF generation (standard library, no AI needed)
- Cross-validation of ICD-10 code ↔ clinical note content before export

---

## 7. Module: Internal administration

### Description
Medical supply inventory management, monthly activity reports generated from aggregate operational data.

### Flow
1. Automatic restocking alert based on historical consumption
2. Monthly reports (visit count, breakdown by type, revenue) generated from Tier 1 (aggregate, non-PHI data)

### Legal restrictions
- Minimal — the data used is aggregate and operational, not individually identifiable

### Value for the physician
- Operational visibility; not a major competitive differentiator, but rounds out the suite

### Tech stack for Romanian
- Supabase for storage, Next.js/React dashboard for visualization
- No LLM processing needed — deterministic logic on aggregate data

---

## 8. Legal restrictions — cross-cutting summary

| Regulation | What it covers | Relevance to the system |
|---|---|---|
| **GDPR (EU Reg. 2016/679), Art. 9** | Health data = special category | Explicit legal basis required for any clinical data processing |
| **Law 190/2018** | GDPR implementation in Romania | Local processing rules, data residency |
| **ANSPDCP Decision 174/2018** | Technical/organizational measures for health data | Reference standard for the security architecture |
| **Law 95/2006** | Healthcare reform; medical record content | Mandatory minimum structure of clinical documentation |
| **Law 46/2003** | Patient rights | Informed consent, including for audio recording |
| **CNAS framework contract (annual)** | Contracting conditions, SIUI reporting | Reporting format and deadlines, procedure codes |
| **Mandatory CNAS online scheduling** (from Q4 2026) | PIAS portal, PNRR-funded | The scheduling module becomes mandatory, not optional, for contracted providers |

**Cross-cutting principle**: AI is a documentation- and administrative-automation assistance tool. The medical act — diagnosis, treatment, prescribing — remains entirely the responsibility of the physician who confirms and signs. No module in this document automates the clinical decision; all of them automate only the work around it.

---

## 9. Recommended prioritization

| Priority | Module | Rationale |
|---|---|---|
| **P0** | Reception & scheduling | Immediate ROI, minimal PHI risk, regulatory pressure (mandatory CNAS Q4 2026) |
| **P0** | PHI minimization gate | Architectural invariant — without it, nothing else can be safely built |
| **P1** | AI Scribe with mandatory review | Biggest time gain, but requires P0 to be functional |
| **P1** | Structured pre-visit form | Easy to build, immediate clinical value |
| **P2** | Post-visit communication | Retention impact, not urgent for MVP |
| **P2** | Semi-automated billing | Operational value |
| **P3** | Internal administration | Real value, but not a differentiator |

---

## 10. V2 — Proposed extensions

Additional modules, evaluated from the physician's and patient's perspective. Marked separately from the v1 modules (§2-7) because most reuse the already-specified scribe pipeline, but a few introduce additional legal risk and must be treated with extra caution.

### 10.1 From the physician's perspective

**Pre-visit brief (history recap)**
- *Description*: before the patient enters, the physician receives a 3-4 line summary — what happened at the last visit, what treatment was given, what follow-up was scheduled
- *Flow*: generated from already-confirmed prior notes (Tier 2), fully reuses the extraction pipeline from §4, just with a different prompt
- *Legal restrictions*: minimal — the source is information already validated by the physician, not newly generated information
- *Value*: quick prep before the consultation, very low implementation cost

**Referral letter generator**
- *Description*: based on the confirmed clinical note, AI drafts a letter to a specialist
- *Flow*: extraction from already-confirmed data → draft → physician review and confirmation (same loop as §1.3)
- *Legal restrictions*: low risk — introduces no new clinical information, only reformats already-validated information
- *Value*: eliminates repetitive manual drafting of standard letters

**Recall for inactive patients**
- *Description*: automatic campaign to patients who haven't visited in X months and have a recommended check-up in their history (e.g., diabetes, hypertension monitoring)
- *Flow*: reuses the communication module (§5), time-elapsed trigger rather than recent-visit trigger
- *Legal restrictions*: same as §5 — template message, not freely generated clinical content
- *Value*: increases retention and revenue with no active effort from the practice

**Billing code optimization**
- *Description*: flag for procedures/services documented in the note but not included in the invoice
- *Flow*: cross-check of confirmed note vs. generated invoice; flags, doesn't auto-add
- *Legal restrictions*: must be built conservatively — alert to the physician only, never automatic invoice completion; otherwise risks sliding toward upcoding
- *Value*: reduces lost revenue from administrative omissions

**Practice dashboard**
- *Description*: revenue, no-show rate, diagnosis/specialty distribution, monthly trends
- *Flow*: extension of the internal administration module (§7), aggregate Tier 1 data
- *Legal restrictions*: minimal — aggregate, non-PHI data
- *Value*: business visibility for a physician running the practice as a business, not just a clinical practice

**Live in-office voice rescheduling**
- *Description*: at the end of the visit, a voice agent interacts live with the patient (voice, not text) to confirm availability and book the next appointment, checking the practice calendar in real time
- *Flow*: a pipeline distinct from scribe — streaming STT (not batch), an AI agent with function calling for availability queries, TTS for the response; runs exclusively on Tier 1 (calendar, name, time), doesn't touch clinical content
- *Legal restrictions*: minimal from a PHI standpoint (doesn't touch Tier 2), but requires explicit transparency — the patient must know they're talking to an automated system, not practice staff
- *Value*: a differentiating patient experience, eliminates the manual rescheduling step at reception
- *Architecture note*: requires an audio session separate from the scribe's ambient capture (the two flows don't overlap on the same stream) and streaming STT with verified Romanian support — less mature than the batch variants used for scribe
- *Simpler alternative to evaluate first*: automatic check-up suggestion from the confirmed note's Plan section + slot selection on a tablet, no voice — captures most of the value with zero latency/voice-recognition risk. Live voice is worth it only if product differentiation justifies the added complexity

**⚠️ Clinical decision support (drug interactions, allergies)**
- *Description*: cross-check of a new prescription against allergies/current medication documented in the chart
- *Legal restrictions*: significant legal risk. Can only exist strictly as a **safety alert**, never as a **treatment recommendation**. The line between the two must be explicitly held in the design, not just in intent
- *Recommendation*: stays on the late roadmap, after the rest of the system is validated, ideally with explicit legal review before implementation

### 10.2 From the patient's perspective

**Visit summary in plain language**
- *Description*: sent automatically after the consultation, in simple Romanian, not medical jargon — what was discussed, what treatment, what's next
- *Flow*: generated from the already-confirmed SOAP note, a second "translate into patient-friendly language" prompt — near-complete reuse of the §4 pipeline
- *Legal restrictions*: minimal — the source is the note already confirmed by the physician, not new content
- *Value*: reduces administrative calls of the "what did the doctor tell me to take" type

**Portal / access to one's own record**
- *Description*: the patient sees history, results, active prescriptions, without calling the practice
- *Legal restrictions*: secure access, robust authentication — the medical record is a special GDPR category even when accessed by its subject
- *Value*: reduces reception's load from repetitive administrative requests

**Lab results ready notification**
- *Description*: automatic alert to the patient when lab results are available, directing them to the physician for interpretation
- *Legal restrictions*: **no direct AI interpretation to the patient** — an availability notification is fine, interpreting the result without passing through the physician is unauthorized medical practice
- *Value*: reduces perceived wait time, keeps the physician as the mandatory interpretation point

**Multilingual support**
- *Description*: translated reception chatbot and post-visit summaries, relevant for Bucharest's expat/immigrant population
- *Flow*: fully reuses the existing LLM infrastructure, only changes the output language
- *Legal restrictions*: minimal
- *Value*: extends the practice's addressable patient base with no significant additional implementation cost

**⚠️ Personalized treatment reminders**
- *Description*: notifications like "did you take your pill?"
- *Legal restrictions*: must stay strictly on the physician-confirmed plan (frequency, time) — never with freely generated content that could be interpreted as additional clinical advice
- *Value*: better treatment adherence, but requires careful design at the boundary with clinical advice

### 10.3 v2 prioritization

| Wave | Modules | Rationale |
|---|---|---|
| **First wave** | Pre-visit brief, patient summary, referral letter | Prompt variations on already-confirmed data — very low marginal development cost, reuses the v1 pipeline almost entirely |
| **Second wave** | Inactive patient recall, billing optimization, practice dashboard | New trigger logic, but no additional legal risk vs. v1 |
| **Late roadmap** | Clinical decision support, personalized treatment reminders | Elevated legal risk — the line between "assistance tool" and "unauthorized medical practice" gets thin; requires clinical validation and possibly explicit legal review before implementation |

---

## 12. Technical architecture — application

Recommended implementation stack: **Next.js (PWA) + Clerk (auth/RBAC) + Supabase (data, including real-time)**.

### 12.1 Next.js as a PWA

Viable, including on iOS in the EU — Apple tried to eliminate home screen web apps in the EU in 2024 (citing the DMA), but reversed the decision after three weeks, under pressure from the European Commission. Starting with iOS 26, any site added to the home screen defaults to opening as a standalone web app.

**Real limitations to keep in mind**:
- No robust background sync — if the app is minimized, it doesn't sync automatically
- Reduced storage quota with eviction after prolonged inactivity (7 days for certain types)
- Camera/microphone work, but permissions are requested per session

**Specific risk for AI Scribe (§4)**: continuous audio capture during the consultation has no robust equivalent of a native app's "background audio session." For the typical flow (phone active, recording screen visible throughout the visit) this is probably not an issue, but **it must be explicitly tested** — under interruptions (incoming call, screen lock) before relying on it in production. Fallback if tests show problems: a thin native shell (Capacitor) for this specific flow only, the rest of the app stays PWA.

### 12.2 Clerk — authentication and multi-tenant RBAC

- **Clerk Organizations = practice.** Each practice is an organization; members (physician, assistant, practice admin) get roles through the built-in permissions system.
- **Patients — a separate user pool, outside organizations.** The patient is not a practice member, they have a many-to-many relationship with practices (can be a patient at several). Passwordless + Google OAuth authentication. Data-level authorization is done by checking `patientId` in queries, not by organization membership.

### 12.3 Supabase — decision: a single provider, no split with Convex

A hybrid architecture was evaluated (Convex for real-time Tier 1, Supabase for Tier 2 PHI). **Final decision: dropped, everything stays on Supabase.**

**Why no split with Convex**: the theoretical benefit (PHI isolation via a separate provider) is weaker than the practical cost — broken referential integrity between systems (a Tier 2 `patientId` referenced from a Tier 1 slot with no foreign key), impossible cross-provider atomic transactions, two providers to maintain (schemas, deploys, monitoring, double billing). Convex now has an EU region (Ireland), so data residency is no longer a decisive argument, but its authorization model (checks written in code, per function) has no equivalent of database-level Row Level Security — for a system whose central invariant is PHI isolation, the lack of an infrastructure-level safety net outweighs the ergonomics of reactive queries.

**Recommended architecture within Supabase — separation via schema + Postgres roles, not just RLS**:
- Two schemas: `tier1` (operational) and `tier2` (PHI), in the same database
- RLS enabled on all `tier2` tables, scoped to `practice_id`/`patient_id`
- **Separate Postgres roles with distinct grants**: `tier1_worker` with access ONLY to the `tier1` schema at the raw permission level (`GRANT`), not just a policy. Even if a code bug queries `tier2` through this role, the request fails at the database level
- Code that processes PHI (scribe, the redaction gate) runs under a separate `tier2_worker` role, isolated in the most carefully reviewed part of the codebase
- This separation is more robust than isolation via a separate provider: it partially protects even against misuse of a `service_role` key that fully bypasses RLS — a provider split would not have prevented an equivalent mistake on the Convex side

**The real-time piece**: Supabase Realtime (Postgres CDC + websocket broadcast) is sufficient for a scheduling calendar with low concurrency per practice. Convex would only win at much higher concurrency profiles (live collaborative editing, high-volume chat) — not the case at the scale of a small practice.

---

## 13. Known limitations and open risks

- STT accuracy on specific Romanian medical terminology isn't publicly validated by any major provider — requires direct testing on a real sample before choosing a final provider
- SIUI integration depends on the availability of an official API; if none exists, export stays dependent on file formats that could change without much notice
- The PIAS portal (CNAS, PNRR-funded) is still under development — exact integration requirements for third-party providers aren't public yet
- The per-practice business model (subscription vs. per-visit) remains to be validated directly with pilot practices, not just anchored in marginal cost
