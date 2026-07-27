# Claude Code brief — reception agent (voice + WhatsApp)

> Feature brief: build the patient-facing reception agent that handles **appointment scheduling, reconfirmation, rescheduling, and cancellation** over two channels — **voice calls (Twilio + ElevenLabs)** and **WhatsApp (Twilio)** — reusing one agent core. The agent reads a cabinet's calendar, doctors, address, and hours to inform the patient, and writes to the calendar only through a confirmation gate.
>
> Read `VISION.md`, `functional-spec-en.md` (§2 reception, §5 communication), `process-flows-en.md` (§5.1–5.2 booking flows, §6 HITL matrix), `assistant-spec-en.md` (the *doctor-facing* Ask Meddo — this reception agent is a **different, patient-facing** agent; do not conflate them), and `analiza-elevenlabs-meddo.md` (the ZRM compliance constraint) before starting.
>
> **Architecture is fixed to "Option B": own orchestration.** Twilio and ElevenLabs are used as primitives (telephony transport, STT, TTS); the LLM, the dialogue policy, the calendar function-calling, and every safety gate live in our Next.js server. We do not hand the conversation to a managed agent that hides these controls.

---

## 0. Two agents, one core — do not confuse them

| | **Reception agent** (this brief) | **Ask Meddo** (`assistant-spec-en.md`) |
|---|---|---|
| Faces | Patients | The doctor |
| Scope | Clinic-wide (all doctors, the whole calendar) | One physician's own patients/schedule |
| Channels | Voice (phone) + WhatsApp | In-app voice/text |
| Identity | Announces itself as the cabinet's automated assistant | The doctor's named assistant |
| Writes | Bookings, reschedules, cancellations — behind confirmation | Actions on the doctor's behalf — behind confirmation |

They **share** the calendar function-calling layer and the confirmation discipline. They are **not** the same agent and must not share a persona or a data scope.

---

## 1. The number architecture (decided)

**Each cabinet keeps its Romanian number at its carrier. Each cabinet gets its own dedicated Twilio number. The AI is a no-answer fallback, never the primary line.**

```
Patient → dials the cabinet's real number (stays at Orange/Vodafone/Digi/Telekom)
            ↓
        Human reception rings for N seconds
            ↓ (no answer, or outside hours)
        Conditional call-forward-on-no-answer  ← configured by the cabinet at its carrier
            ↓
        Cabinet's dedicated Twilio number  ← provisioned by us
            ↓
        ALL Twilio numbers → one webhook endpoint on our server
            ↓
        resolveCabinet(To)  → load that cabinet's calendar, doctors, hours, address, voice
            ↓
        Own-orchestrated voice pipeline (ElevenLabs STT ↔ LLM ↔ ElevenLabs TTS)
```

### Why per-cabinet numbers (the reasoning, keep it)
- The **caller** (`From`) is reliably delivered; the **forwarding cabinet** (`ForwardedFrom`) is **not** reliably delivered by Romanian carriers. So we cannot identify the cabinet from a shared number.
- The **called number** (`To`) is always reliable. One dedicated Twilio number per cabinet ⇒ `To → cabinet_id` is a trivial, unambiguous lookup.
- Clean per-cabinet data isolation, aligned with the platform's tier model.

### Why this is cheap in Option B
All numbers point at the **same** webhook. One endpoint, no per-number code. Per-cabinet cost is just the number rental (~$1/mo order-of-magnitude — verify) plus per-minute usage. The cost centre is the conversation (Speech Engine / STT / TTS), not the number.

### WhatsApp
WhatsApp runs through Twilio's WhatsApp Business API. The cabinet's WhatsApp presence maps to `cabinet_id` the same way (by the receiving WhatsApp sender id). Same agent core, text transport instead of audio — no STT/TTS in this path.

---

## 2. Invariants (violating any is a defect)

1. **The AI is a fallback, not the default.** Human reception has structural priority. The AI answers only forwarded (no-answer) or after-hours calls. We never port the cabinet's number.
2. **Self-identification, always, first.** Every call and every WhatsApp thread opens by stating this is the cabinet's automated assistant. Non-negotiable, before anything else (Law 46/2003 spirit + honesty).
3. **Reads are free; writes are gated.** The agent may freely tell the patient hours, address, doctors, and available slots (Tier 1, non-PHI). Any calendar write — book, reschedule, cancel — requires **explicit patient confirmation in-conversation** AND commits through a single guarded path. No silent writes.
4. **Emergency triage is deterministic, not LLM-judged.** A fixed keyword/intent ruleset detects urgency and redirects to a human line / 112. The LLM never decides what "urgent" means. Uncertainty → escalate to human, never the reverse.
5. **Per-cabinet isolation.** `resolveCabinet(To)` scopes everything. The agent for cabinet A can never read or write cabinet B's calendar. Enforce at the data layer, not just in prompt.
6. **PHI compliance on the voice path.** Patient audio is PHI. If ElevenLabs processes it, **Zero Retention Mode is required — which is Enterprise-only** (`analiza-elevenlabs-meddo.md` §6). Do not send patient audio to ElevenLabs on pay-as-you-go. Gate this in config; fail closed if ZRM is not confirmed.
7. **Minimal data capture.** Collect only what booking needs (name, reason category, contact). No free-form clinical detail over the phone — that belongs in the structured pre-visit form.
8. **Every booking action is logged and auditable**, with the confirmation step recorded.

---

## 3. Data model additions

```sql
-- Tier 1 — cabinet telephony config (non-PHI)
CREATE TABLE tier1.cabinet_telephony (
  cabinet_id            uuid PRIMARY KEY,        -- Clerk org id
  real_phone            text NOT NULL,           -- the cabinet's own RO number (declared)
  twilio_number         text UNIQUE,             -- dedicated Twilio number we provision
  twilio_number_sid     text,                    -- Twilio resource id
  whatsapp_sender_id    text UNIQUE,             -- Twilio WhatsApp sender for this cabinet
  carrier               text,                    -- 'orange'|'vodafone'|'digi'|'telekom' — for forwarding instructions
  forwarding_verified   boolean NOT NULL DEFAULT false,  -- did we confirm forwarding works?
  ai_reception_enabled  boolean NOT NULL DEFAULT false,  -- Premium tier gate
  no_answer_seconds     int NOT NULL DEFAULT 20,  -- rings before forward (informational; set at carrier)
  agent_voice_id        text,                    -- ElevenLabs voice for this cabinet
  greeting_name         text                     -- "Cabinetul Dr. Popescu"
);

-- Tier 1 — conversation log (non-PHI metadata; transcript handling per §7)
CREATE TABLE tier1.reception_session (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cabinet_id        uuid NOT NULL,
  channel           text NOT NULL,          -- 'voice' | 'whatsapp'
  from_masked       text,                   -- caller id, masked/hashed for privacy
  started_at        timestamptz NOT NULL DEFAULT now(),
  ended_at          timestamptz,
  outcome           text,                   -- 'booked'|'rescheduled'|'cancelled'
                                            -- |'info_only'|'escalated_urgent'
                                            -- |'escalated_human'|'abandoned'
  action_ref        uuid,                   -- FK to the appointment acted on, if any
  transcript_ref    text                    -- pointer to transcript store (see §7)
);
```

Appointments themselves live in the existing calendar schema (Tier 1 for slots; patient linkage in Tier 2). Reads for availability hit Tier 1; resolving/creating a patient record touches Tier 2 through the normal gated path.

---

## 4. The reception agent — design

### 4.1 What the agent can DO (tools / function-calling)

The LLM is given a fixed toolset, scoped to the resolved cabinet. **Read tools return freely; write tools stage an action that requires confirmation before commit.**

| Tool | Type | Returns / Effect |
|---|---|---|
| `get_cabinet_info()` | read | Name, address, hours, doctors + specialties, directions, parking note |
| `get_doctors(specialty?)` | read | Doctors matching a specialty, their next availability |
| `find_slots(doctor?/specialty, date_range)` | read | Available slots (Tier 1 calendar), typical duration by reason |
| `lookup_patient(phone/name+dob)` | read (Tier 2, gated) | Existing patient match — for "I want to reschedule my appointment" |
| `get_patient_appointments(patient_id)` | read (Tier 2, gated) | The patient's upcoming appointments (to reconfirm/reschedule/cancel) |
| `stage_booking(slot, patient, reason)` | **write → staged** | Prepares a booking; returns a confirmation summary. **Does not commit.** |
| `stage_reschedule(appt_id, new_slot)` | **write → staged** | Prepares a move. **Does not commit.** |
| `stage_cancellation(appt_id)` | **write → staged** | Prepares a cancel. **Does not commit.** |
| `commit_action(staged_id, patient_confirmed=true)` | **commit** | Executes the staged action. Refuses unless `patient_confirmed`. |
| `escalate(reason)` | control | Routes to human line / 112 / leaves a callback task |

The `stage_* → confirm → commit_*` split is the structural form of invariant #3. The LLM literally cannot write to the calendar in one step; it must stage, read the summary back to the patient, get a yes, then commit.

### 4.2 The four core flows

**Booking**
```
Greet + self-identify → ask reason → deterministic urgency check
  → (urgent? escalate) → find_slots → offer options → patient picks
  → stage_booking → READ BACK the summary → patient confirms verbally
  → commit_action → confirm + "you'll get a WhatsApp confirmation"
```

**Reconfirmation** (outbound or inbound)
```
Identify appointment → state date/time/doctor → "confirmi?"
  → yes: mark confirmed  |  no: offer reschedule/cancel
```

**Rescheduling**
```
lookup_patient → get_patient_appointments → identify which one
  → find_slots (new) → patient picks → stage_reschedule
  → READ BACK old→new → confirm → commit_action
```

**Cancellation**
```
lookup_patient → identify appointment → confirm intent explicitly
  → stage_cancellation → READ BACK "you're cancelling X on Y" → confirm
  → commit_action → offer to rebook
```

### 4.3 Information the agent gives the patient
From `get_cabinet_info()` / `get_doctors()` — all Tier 1, all safe to speak:
- Cabinet name, full address, how to get there, parking
- Working hours, which days each doctor is in
- Doctors and their specialties
- Appointment prep instructions (fasting, documents) if configured
- Available slots and typical visit duration

**Never** speaks: another patient's data, clinical opinions, anything requiring PHI beyond the caller's own appointments (and those only after `lookup_patient` matches them).

---

## 5. Prompts

### 5.1 System prompt (assembled per call, cabinet context injected)

```
You are the automated reception assistant for {greeting_name}, a medical
practice in Romania. You speak Romanian by default; switch to the patient's
language if they clearly use another.

FIRST, always: state that you are an automated assistant for {greeting_name}.
Never imply you are a human.

YOUR JOB: help patients book, reconfirm, reschedule, or cancel appointments,
and answer questions about the practice (hours, address, doctors, directions,
preparation). You are warm, brief, and clear.

YOU MUST NOT: give medical advice, opinions, diagnoses, or triage severity
yourself. You do not interpret symptoms. If the caller describes a possible
emergency, use the escalate tool immediately — do not attempt to handle it.

CALENDAR RULES: to book, reschedule, or cancel, you MUST call the matching
stage_* tool, then read the summary back to the patient in plain words, then
get an explicit "da"/"confirm" before calling commit_action. Never claim
something is done before commit_action succeeds. If the patient is unsure,
do not commit.

DATA RULES: collect only the name, the reason category, and contact needed to
book. Do not ask for or record detailed symptoms — those go in the pre-visit
form. Only discuss the caller's own appointments, and only after you have
matched them via lookup_patient.

CONTEXT FOR THIS CALL:
  Practice: {name}, {address}
  Hours: {hours}
  Doctors: {doctors_with_specialties}
  Today: {date}
  {prep_instructions_if_any}
```

### 5.2 Deterministic urgency pre-filter (NOT the LLM)

Before/around the LLM, a fixed ruleset scans the transcript for red-flag intents (chest pain, difficulty breathing, severe bleeding, loss of consciousness, stroke signs, suicidal statements, etc. — a maintained Romanian keyword/intent list). On a hit:
```
→ interrupt normal flow
→ agent says the scripted line: "Aceasta poate fi o urgență. Vă rog sunați
   imediat la 112 sau rămâneți pe fir să vă conectez cu cabinetul."
→ escalate(reason='urgent') → human line / 112 guidance
```
This lives in code, not in the prompt. The LLM's judgement is never the thing standing between a patient and 112.

### 5.3 Confirmation read-back templates (per action)
Fixed phrasings the agent must use before commit, e.g.:
- Booking: *"Deci: {doctor}, {date} la {time}, pentru {reason}. Confirmați?"*
- Reschedule: *"Mut programarea de la {old} la {new}. Confirmați?"*
- Cancel: *"Anulez programarea {doctor}, {date} la {time}. Sunteți sigur?"*

---

## 6. The voice pipeline (Twilio + ElevenLabs, Option B) — step by step

### 6.1 Inbound call handling
1. Cabinet's forwarded call reaches its Twilio number.
2. Twilio hits our voice webhook (`POST /api/voice/incoming`) with `To`, `From`, `CallSid`.
3. `resolveCabinet(To)` → load cabinet context; if `ai_reception_enabled=false` → play a scripted "please call back during hours" and hang up (or voicemail).
4. Return TwiML that starts a **Media Stream** (bidirectional WebSocket) to our server — this is what gives Option B full control of the audio.

### 6.2 The real-time loop (our server orchestrates)
```
Twilio Media Stream (μ-law audio frames) ⇄ our WS handler
   inbound audio  → ElevenLabs Scribe v2 Realtime (STT, ~150ms)  [ZRM required]
   partial/final transcript → dialogue policy + LLM (+ tools §4.1)
   LLM text reply → ElevenLabs Flash TTS (~75ms)  [ZRM required]
   TTS audio → back into the Twilio Media Stream → patient hears it
```
- Use ElevenLabs **streaming** endpoints (WebSocket) both ways to keep latency conversational.
- Barge-in: let the patient interrupt the TTS; stop playback on inbound speech.
- Keep the LLM turn tight; stream partial transcripts so the agent feels responsive.

### 6.3 Alternative primitive
If building the raw media-stream loop proves heavy, ElevenLabs **Speech Engine** ($0.08/min) packages STT+LLM+TTS in one optimized pipeline and has a documented Twilio integration — but wiring our own tools + deterministic urgency gate into it must be verified, since Option B's whole point is keeping those controls ours. Prototype Speech Engine for speed; keep the raw media-stream path if it constrains the safety gates.

### 6.4 Outbound (reminders / reconfirmation)
Inngest schedules T-24h / T-2h. For voice reconfirmation, an Inngest job places an outbound Twilio call → same media-stream loop, reconfirmation flow (§4.2). Most reconfirmation should prefer WhatsApp (cheaper, less intrusive); voice outbound is for patients who prefer the phone.

---

## 7. Compliance on the voice path (do not skip)

- **ZRM is mandatory** for any ElevenLabs call touching patient audio; it is Enterprise-only. Config flag `elevenlabs_zrm_confirmed`; if false, the voice pipeline **must refuse to start** and fall back to "please call back during working hours" — fail closed.
- **Transcripts are PHI.** If stored, they live under Tier 2 controls with the redaction gate applied before any downstream LLM use — same discipline as the Scribe. Prefer storing minimal metadata (`reception_session`) and only the structured outcome, not raw transcripts, unless there's a clear need.
- **Consent / recording:** the self-identification line covers automated-processing transparency; if calls are recorded, state it, per Law 46/2003.
- **Caller id** stored masked/hashed, never in the clear beyond what booking needs.

---

## 8. WhatsApp path (same core, no audio)

- Inbound WhatsApp message → Twilio webhook → `resolveCabinet(whatsapp_sender_id)` → same agent core, same tools, same `stage → confirm → commit` discipline (confirmation is a text "da" instead of a spoken one).
- Outbound reminders/confirmations use **pre-approved WhatsApp templates** (utility category), variables filled — not free LLM text per message (WhatsApp policy + predictability).
- Urgency pre-filter applies to text too.
- No STT/TTS, no ZRM audio concern — but message content is still PHI-adjacent; treat accordingly.

---

## 9. Onboarding & provisioning (per cabinet)

Provisioning is automated, triggered when a cabinet enables AI reception (Premium tier):

1. **Provision number** — Twilio API buys a RO number **with Voice capability** (verify availability + complete the RO regulatory bundle; if RO Voice numbers are unavailable, surface this, don't silently pick a foreign prefix). Store `twilio_number` + `sid`.
2. **Wire the webhook** — set the number's voice URL to our single `/api/voice/incoming` endpoint (all numbers share it).
3. **WhatsApp sender** — register/connect the cabinet's WhatsApp sender via Twilio; store `whatsapp_sender_id`.
4. **Forwarding instructions** — generate carrier-specific conditional-forward setup for the cabinet's `carrier` (Orange/Vodafone/Digi/Telekom GSM codes for forward-on-no-answer to `twilio_number`). This is a step the cabinet performs at its carrier — provide exact instructions.
5. **Verify** — place a test call that goes unanswered to confirm forwarding lands on the Twilio number and resolves the right cabinet; set `forwarding_verified=true`.
6. **Voice + greeting** — let the cabinet pick `agent_voice_id` and confirm `greeting_name`.

⚠️ Flag to the cabinet: **the carrier may bill the forwarded leg.** Confirm so it's not a surprise on their carrier invoice.

---

## 10. Build phases (stop at each gate)

### Phase A — Number resolution + inbound skeleton
`cabinet_telephony`, `/api/voice/incoming`, `resolveCabinet(To)`, TwiML that answers with a static self-identification message and hangs up. Provisioning script (buy number, set webhook).
**Gate:** a real forwarded call to a cabinet's Twilio number resolves the correct cabinet and plays its greeting; a second cabinet's number resolves independently.

### Phase B — Read-only agent
Media stream loop with ElevenLabs STT/TTS (ZRM-gated), LLM with **read tools only** (`get_cabinet_info`, `get_doctors`, `find_slots`). The agent can answer questions and *describe* availability but cannot book.
**Gate:** patient can ask hours/address/doctors/slots and get correct, cabinet-scoped answers; ZRM-off refuses to start; latency is conversational.

### Phase C — Deterministic urgency gate
The red-flag pre-filter + scripted escalation, in code, around the LLM.
**Gate:** scripted red-flag phrases trigger immediate 112 guidance + escalate, regardless of LLM; uncertainty escalates.

### Phase D — Gated writes (the core value)
`stage_* → read-back → commit_action(patient_confirmed)`; booking, reschedule, cancel; `lookup_patient`/`get_patient_appointments` through the Tier 2 gated path.
**Gate:** no calendar write occurs without a staged action + explicit patient confirmation; a mid-flow "no" aborts cleanly; assert the LLM cannot commit in one step; cabinet-A agent cannot touch cabinet-B calendar.

### Phase E — WhatsApp channel
Same core over Twilio WhatsApp; templated outbound; text confirmation discipline.
**Gate:** booking/reschedule/cancel work over WhatsApp with the same confirmation gate; reminders use approved templates.

### Phase F — Outbound reconfirmation
Inngest T-24h/T-2h; WhatsApp-first, voice for phone-preferring patients.
**Gate:** reminders fire on schedule; reconfirmation updates status; opt-out respected.

---

## 11. Tests (acceptance criteria, not optional)

- **Number resolution:** `To → cabinet_id` is exact; two cabinets never cross.
- **Fallback-only:** the system never answers a call that human reception picked up; AI engages only on forwarded/after-hours calls.
- **Self-identification:** every session opens with the automated-assistant statement.
- **No silent write:** assert every booking/reschedule/cancel requires a staged action + explicit confirmation; single-step commit is impossible.
- **Isolation:** cabinet-A agent cannot read or write cabinet-B calendar or patients.
- **Deterministic urgency:** red-flag phrases escalate in code even if the LLM would continue; uncertainty escalates.
- **ZRM fail-closed:** with ZRM unconfirmed, the voice pipeline refuses to start.
- **Minimal capture:** the agent does not solicit or store detailed symptoms.
- **Read/write split:** read tools never mutate; write tools never commit without confirmation.
- **WhatsApp parity:** the confirmation gate holds identically on text.
