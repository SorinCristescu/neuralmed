# Processes and flows — practice and patient

> Companion document to the functional specification (`functional-spec-en.md`). There, processes are organized by module; here they're organized by **time-based flow** — what happens, in what order, and above all **where a human intervenes, mandatorily or conditionally**.

---

## 1. Practice onboarding

Happens once, before the practice starts using the platform.

1. **Create clinic account** — registration, Clerk organization creation (the owner-physician becomes admin+physician)
2. **Team setup** — the owner invites each physician (with specialty) and the assistant/reception, assign roles (physician, assistant, admin). 🟣 Billing seat count = owner + each additional onboarded physician. In a solo practice this step collapses to just the owner.
3. **Per-physician setup** — each invited doctor onboards on accept: their specialty, their working hours (`member_availability`), and their own forms
4. **Upload existing form** — the physician uploads the PDF/Word form currently in use
5. **AI-proposed automatic mapping** — the system proposes matching the form's fields to the internal schema (`PracticeTemplate`)
6. **🔴 Mapping confirmation — human, mandatory, one-time** — the physician validates or corrects the proposed mapping
7. **Operational setup** — visit types (with specialty, prices, typical durations), CNAS/SIUI integration if applicable
8. **Clinic active** — from here on, all flows in sections 3-6 become available for every onboarded doctor

**Why step 5 is the only hard point in onboarding**: an incorrect field mapping would propagate into every note generated afterward. The cost of a one-time check now is far lower than the cost of repeated correction later.

---

## 2. Patient onboarding

Happens at a patient's first interaction with the platform, regardless of practice.

1. **First contact** — usually through the reception chatbot (WhatsApp) or a phone call to the practice's number, or, more rarely, directly through the portal
2. **Account creation** — passwordless (magic link) or Google OAuth, no password to remember
3. **🔴 Explicit consents, collected separately** — not a single one, but several, because they cover different legal bases:
   - general consent for processing contact data (GDPR)
   - consent for processing health data (GDPR Art. 9, distinct basis)
   - consent for audio recording of consultations (Law 46/2003) — collected separately, in the office, at the first visit, not at account creation
4. **Minimal profile** — name, contact info; the rest of the data appears organically as the patient interacts with practices

**Note**: the patient is not a "member" of any practice (§12.2 of the functional specification) — the account is independent, the relationship with each practice builds up as they have appointments there.

---

## 3. Customer journey — Practice (daily cycle)

What the physician/practice experiences, day to day, after onboarding.

### 3.1 Automated reception (background, continuous)
On WhatsApp, the chatbot handles bookings, rescheduling, and FAQs throughout the day, with no intervention. On the phone, reception remains the first option — AI picks up the call **only if no one answers** within a configurable number of rings (conditional call forwarding on no-answer, at the carrier level, without changing the practice's number). **⚪ No human** in either case once AI takes over — urgency triage is on deterministic rules (keywords), not free interpretation; if an urgency signal appears, it **🟡 automatically escalates** to the human phone line or emergency services, without the AI deciding on its own what "urgent" means.

### 3.2 The consultation
The physician opens the visit from the schedule, the scribe starts audio capture (with consent already collected during patient onboarding). The consultation proceeds normally — nothing requires AI attention at this point.

### 3.3 Closing the visit → background processing
The physician marks the visit as ended. From here, transcription, PHI redaction, and structured extraction run asynchronously (Inngest), with no wait for the physician.

### 3.4 🔴 Review and confirmation — the day's central point
Between patients or at the end of the schedule, the physician sees the generated drafts:
- clinical note — per-field confirmation
- prescription/dosage — separate confirmation, per line, deliberately increased friction
- ICD-10 code — chosen from autocomplete, not freely generated

**No draft becomes part of the record without this step.** It's the only point in the entire daily cycle where the platform requires, not just permits, the physician's explicit attention.

### 3.5 Optional follow-up
If applicable, the physician checks "follow up in N days" with a predefined question template. **🔵 Human trigger, automated execution** — from here, the system takes over entirely.

### 3.6 Billing and reports (background, cron)
Invoices generated from confirmed visits, SIUI export per the CNAS calendar, monthly reports — all from data already validated at step 3.4, hence **⚪ no additional intervention**.

---

## 4. Customer journey — Patient (per visit)

### 4.1 Booking
Via text chatbot (WhatsApp), phone (reception with AI fallback if no one answers), or, if enabled, a live in-office voice agent for booking the next visit. **⚪ No human** in the AI's normal path — slot allocation is calendar determinism, not clinical interpretation; on the phone, the human remains the structural first option, AI is a backup, not a replacement.

### 4.2 Confirmation and reminders
T-24h and T-2h, automatic, via WhatsApp. **⚪ No human.**

### 4.3 Pre-visit
Structured form, adapted to the visit reason, filled out at home. Structured data (checkbox/scale), not free-form symptom interpretation — **⚪ no human**, but also no generative AI on the content of responses.

### 4.4 The visit
Consultation with the physician; the scribe records in the background. From the patient's perspective, nothing differs from a normal visit, aside from the visibly displayed recording consent.

### 4.5 Post-visit
- Summary in plain language, generated from the note already confirmed by the physician (step 3.4) — **⚪ no human**, because the source is already validated
- If the physician enabled follow-up (step 3.5): automatic message at the set time

### 4.6 Collecting the follow-up response
This is where the most nuanced form of human-in-the-loop in the entire system appears — detailed in §6.4.

---

## 5. Detailed flows

### 5.1 Booking via text chatbot

```
Patient writes → AI Agent extracts intent + reason + doctor preference →
  → if urgent (deterministic rules): 🟡 human/emergency redirect
  → otherwise: map reason → visit_type/specialty → eligible physicians →
    (named doctor → that doctor's calendar | else "any available" → across all matching doctors) →
    availability check per physician (Tier 1) → slot proposal →
    patient confirmation → booking (resolves to a specific physician) → ⚪ no human
```

In a solo practice this collapses to the single-physician case. In a multi-physician / multi-specialty clinic, the agent searches the whole clinic's calendar for the requested specialty and honors the patient's doctor and date preferences.

### 5.2 Phone booking (AI fallback)

```
Call comes in on the practice number → reception rings (configurable timeout) →
  IF a human answers: normal flow, AI does not intervene at all
  IF unanswered (or outside business hours): conditional forwarding
    → dedicated Twilio number → AI voice agent explicitly identifies itself →
    streaming STT → calendar function calling (Tier 1, same doctor-resolution as §5.1) → TTS →
    patient confirmation → booking → ⚪ no human
```

Same agent and same function-calling logic as §5.3 (live rescheduling) — only the audio transport differs (phone line, not local microphone). The human has structural priority; AI is a fallback, not the default channel.

### 5.3 Live voice rescheduling (v2)

```
Patient speaks (in the office) → streaming STT → AI Agent (function calling) →
  checks Supabase Tier 1 → proposes a slot via TTS →
  patient confirms verbally → booking → ⚪ no human
```

Runs exclusively on calendar data (Tier 1), doesn't touch clinical content. Mandatory transparency: the patient must be explicitly informed they're speaking with an automated system.

### 5.4 AI Scribe — complete flow

```
Audio capture (visible consent) → batch transcription →
  PHI redaction gate → PracticeTemplate-driven extraction →
  🔴 physician review & confirmation (mandatory, per field) →
  Tier 2 save
```

The only flow in the entire system where every run implicitly produces an artifact requiring human attention — there is no "silent" variant of this flow.

### 5.5 Post-visit response collection (v2)

```
Follow-up sent (human trigger at step 3.5, automated execution) →
  patient response (structured button OR free text) →
  
  IF structured (Yes/No/scale): ⚪ no human, direct log
  
  IF free text: AI classification into 3 categories →
    "stable"          → ⚪ auto-log, no human touch
    "needs attention"  → 🟡 task for physician/reception, NOT automatic action
    "urgent"           → 🟡 automatic message directing to emergency services
                            (deterministic rule) + immediate practice alert
    uncertain/ambiguous → treated by default as "needs attention"
                            (rule: uncertainty → escalation, never the reverse)
```

The classifier routes, it doesn't make clinical decisions — the difference between "AI triages" (forbidden) and "AI routes to the right human" (acceptable).

---

## 6. Human-in-the-Loop matrix

All points of human interaction in the system, with the exact type of intervention.

**Legend:**
- 🔴 **Mandatory confirmation** — nothing is saved/sent without an explicit click
- 🟡 **Conditional escalation** — automatic by default, human intervenes only on exception
- 🔵 **Human trigger, automated execution** — human starts it, the system finishes on its own
- ⚪ **No human intervention** — deterministic/structured, safe by design
- 🟣 **One-time confirmation at setup** — human involved once, at onboarding

| Process | Type | Detail |
|---|---|---|
| `PracticeTemplate` mapping | 🟣 | Confirmed once, at practice onboarding |
| GDPR/recording consents | 🟣 | Collected explicitly, once per legal basis |
| Urgency triage (reception chatbot) | 🟡 | Deterministic rules; urgency → human/emergency redirect |
| Booking (text, voice, or phone) | ⚪ | Calendar slot allocation, no clinical interpretation. On the phone, reception has structural priority — AI takes over only if no one answers, so it's not quite "no human," it's "human first, AI as backup" |
| T-24h / T-2h reminders | ⚪ | Template message, no AI generation |
| Pre-visit form | ⚪ | Structured (checkbox/scale), no free interpretation |
| AI Scribe — clinical note | 🔴 | No field saved without explicit confirmation |
| AI Scribe — prescription/dosage | 🔴 | Separate per-line confirmation, increased friction |
| AI Scribe — ICD-10 code | 🔴 | Strictly autocomplete, prevented by design, not just by review |
| Pre-visit brief (v2) | ⚪ | Generated from already-confirmed notes, no new risk |
| Referral letter (v2) | 🔴 | Draft from confirmed data, mandatory review |
| Post-visit communication | 🔵 | Physician checks a box once, sending is automatic |
| Patient response collection (v2) | 🟡 | "Stable" auto-logs; the rest escalates to a human |
| Inactive patient recall (v2) | ⚪ | Time-based trigger, template message |
| Billing optimization (v2) | 🟡 | Alert to the physician only, never automatic completion |
| Clinical decision support (v2 ⚠️) | 🟡 | Strictly a safety alert, never a treatment recommendation |
| Lab results notification (v2) | 🔴 + ⚪ mixed | Availability notification is automatic; interpretation stays exclusively with the physician |
| Billing / SIUI export | 🔴 | Codes validated by a human before export |
| Dashboard / reports | ⚪ | Aggregate, non-PHI data, no risk |

---

## 7. Cross-cutting principle

Three rules explain every decision in the table above:

1. **Any content entering the official patient record or becoming part of the medical act (note, prescription, diagnosis code) goes through 🔴 mandatory confirmation.** No exceptions, no matter how good the model appears.
2. **Any decision with an ambiguous clinical signal (serious or not, urgent or not) conditionally escalates (🟡) to a human, under the default rule "uncertainty → escalation."** AI can route, it cannot triage.
3. **Everything purely administrative, structured, and free of interpretation (booking, reminders, aggregate reports) runs ⚪ with no human**, because full automation is safe exactly where there's no ambiguity to interpret.

Human-in-the-loop isn't a fixed level of friction applied uniformly — it's calibrated to risk, point by point, for each process in the matrix.
