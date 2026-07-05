# Doctor-Facing Assistant ("Ask NeuralMed") — Functional Specification

> Feature specification for a net-new v2 module: a conversational assistant the **physician** talks to (voice or text) to interrogate their own practice data and trigger confirmed actions. Companion to `functional-spec-en.md`; slots into the roadmap as **Phase 9**. Every other NeuralMed module automates the work *around* the medical act — this one gives the physician a conversational query surface over the data those modules produce.
>
> **Two decisions in this spec deliberately override documented invariants** (full PHI to the LLM; a named, personality-forward assistant). They are the product owner's explicit choice. This spec implements them but keeps the legal/brand consequences as gating work — see §7.

---

## 1. Relationship to the core architectural principle

NeuralMed's central invariant (`functional-spec-en.md §1`) has two halves. This feature treats them differently:

- **"No AI output saved without an explicit physician click"** — *fully preserved and reinforced.* Every action the assistant can take (booking, reschedule, cancel, message draft) surfaces a confirmation card and commits nothing on its own (§4).
- **"No PHI reaches an external LLM without the redaction gate"** — *deliberately amended for this feature only.* By product decision, the assistant sends the treating physician's **own** patients' clinical data to Claude unredacted, because redaction would strip the very names/details the physician is asking about. This is confined to one narrow, audited, physician-scoped path (§3.3) and is gated on a legal review (§7).

The two-tier data model, per-physician RLS scoping, Postgres-role separation, and mandatory audit logging are all **unchanged** and are what make the amendment containable.

---

## 2. Module: Ask NeuralMed (doctor-facing assistant)

### Description
A persistent assistant, reachable from anywhere in the practice app, that answers a physician's questions about their **own** appointments, patients, follow-ups, billing, and clinical activity — by text or voice — and can perform bookings, reschedules, cancellations, and follow-up message drafts, each behind a mandatory confirmation. It is Siri-like by explicit product decision: nameable, voice-capable, personality-forward — while still identifying as automated.

It is **not** a clinical decision-support tool. It surfaces and organizes what already exists in the record; it does not suggest diagnoses or treatment (that line is held per `functional-spec-en.md §10.1 ⚠️ CDS`).

> **Two distinct agents — do not conflate.** The **reception agent** (Phases 3/6, `technical-architecture-en.md §3.4`) is *clinic-wide* and *patient-facing*: it books *any* eligible doctor across the practice, runs on Tier 1 only, and in multi-physician clinics routes by specialty + patient doctor-preference. This **doctor-facing assistant** (Phase 9) is the opposite: *single-physician* and scoped to the logged-in doctor's *own* data (Tier 1 + physician-scoped Tier 2). A physician using Ask NeuralMed sees only their own patients/appointments; the reception agent, when booking, sees the whole clinic's calendar but no clinical content. They share the Claude tool-calling pattern and the voice stack, not their scope.

### Scope of what the physician can ask (real examples, mapped to existing data)
- **Schedule** — "What's on my schedule today?", "When's my next free slot Thursday?" (`tier1.appointments`)
- **Patient context** — "Summarize Ana Popescu's last visit", "What treatment did I give this patient?" (`tier2.visits`, `tier2.notes` — physician-scoped)
- **Recall / follow-ups** — "Who's overdue for monitoring?", "Which chronic patients haven't come in?" (recall job data; addresses the documented "which INR patient hasn't come in" anxiety)
- **Billing** — "What's outstanding this month?", "Any confirmed notes not yet invoiced?" (`tier1.invoices`)
- **Own activity / pending work** — "How many notes am I waiting to review?", "What's my confirm-without-edit rate?" (review queue, `ai_usage`/quality metrics)

### Actions the physician can trigger (each → confirmation, §4)
Book a follow-up, reschedule/cancel an appointment, draft a follow-up message to a patient. Never a clinical write (note/prescription) — those stay in their dedicated confirmation flows.

### Value for the physician
- Collapses three surfaces (schedule, review queue, reports) into one question.
- Removes the background "which patient am I forgetting" load by making recall *askable* instead of *hunted*.
- Hands-free between patients (voice), which the manual dashboards can't offer.

---

## 3. Architecture

### 3.1 Reuse, don't rebuild
The assistant is a **new consumer of infrastructure other phases already build**:

| Reused component | Source | Role here |
|---|---|---|
| Claude client wrapper (Sonnet 5 / Haiku 4.5 routing) | `src/lib/ai/client.ts` (TASK-022) | All LLM calls |
| Tool-calling agent pattern | reception agent (TASK-051/074) | Same shape, different toolset |
| Deepgram Flux (streaming STT, `ro`) | Phase 6 (TASK-073) | Voice input |
| ElevenLabs TTS (Romanian) | Phase 6 (TASK-073) | Spoken answers |
| Audit log write-through | TASK-010 | Logs every tier2 read |
| Session context + RLS session vars | TASK-009 | Physician scoping |

### 3.2 The agent
- Haiku 4.5 routes/handles most turns; Sonnet 5 escalation for multi-step synthesis (same routing philosophy as reception).
- **Toolset** — read tools return structured data the model may summarize; write tools return a *proposal*, never a commit:
  - *Read:* `getSchedule`, `getPatientSummary`, `getPatientHistory`, `getFollowupsDue`, `getRecallList`, `getBillingStatus`, `getPendingReviews`, `getMyActivityStats`
  - *Write (→ confirmation card):* `proposeBooking`, `proposeReschedule`, `proposeCancellation`, `proposeFollowupMessage`
- **Scoping is structural, not prompt-based.** Every tool runs through the tier2 data layer under `SET LOCAL app.member_id` with `physician_id` RLS + the `tier2_worker` Postgres role. The agent physically cannot read another physician's or another practice's patients — no prompt can widen this. This is the safety net that makes §3.3 acceptable.

### 3.3 The PHI path (the amendment), narrowly scoped
Because clinical answers require real names/details, the assistant uses a dedicated entry point — `assistantClinicalContext(physicianId, patientRef)` — distinct from `redactionGate()`:
1. Asserts the caller **is the treating physician** for that patient (RLS-enforced, re-checked in code).
2. Writes an `audit.access_log` row (actor, patient_ref, "assistant_read", ts).
3. Returns raw tier2 to `ai/client.ts` under an explicit `authorizedPhysicianContext` flag — the **only** flag the client accepts besides gated text. All other tier2-tagged text still throws (the TASK-022 enforcement hook is untouched for every other path).

**Safeguards that stay:** physician-only scope, EU processing, Deepgram + Claude zero-retention, no PHI in Inngest events / Sentry / PostHog, per-read audit. The reversible `redaction_map` and Tier-1 flows are unaffected.

### 3.4 Voice pipeline — two activation modes (per-device setting)
- **Push-to-talk (default, all devices):** mic button → capture → Deepgram Flux (`ro`) → agent → answer (text always; TTS optional). No always-on audio, no consent conflict. This is the shippable baseline.
- **Continuous listening (opt-in, desktop only):** on-device wake-word via **Picovoice Porcupine** (WASM in the browser — net-new dependency) trained on the physician's chosen assistant name. **Nothing streams off-device until the wake word fires** — the distinction between "always recording" and "waiting for its name." Then the same Flux → agent → answer path. Enforced constraints:
  - Desktop/plugged context only (removes the PWA battery/reliability objection).
  - **Auto-suspends while an AI Scribe consultation is active** — the two never contend for the microphone, and the assistant never captures a consultation the Scribe already owns.
  - A **permanent, visible "listening" indicator** (trust + legal).
  - Clinical answers **default to on-screen**, not spoken — speaking a patient's PHI aloud in a room that may contain the *next* patient is a disclosure risk (see §5). Spoken PHI is an explicit per-answer opt-in.
- **Duplex note:** true full-duplex streaming voice depends on the Phase 6 WebSocket/media-stream layer. The push-to-talk (turn-based) mode does not; it ships independently.

### 3.5 Persona
A per-member `assistant_config` (Tier 1, non-PHI) stores the chosen name, ElevenLabs voice, activation-mode preference, and the spoken-PHI opt-in. Personality-forward tone per product decision — but the assistant **still identifies as automated** (kept because it's cheap insurance and mandatory the moment any output could reach a patient). See the brand tension in §7.

---

## 4. Human-in-the-loop states (this module)

Using the HITL legend (`process-flows-en.md §161–166`):

| Interaction | State | Rule |
|---|---|---|
| Answering a question (read) | ⚪ No human intervention | Read-only, physician-scoped, safe by design; every tier2 read audited |
| Proposing a booking / reschedule / cancel | 🔴 Mandatory confirmation | Confirmation card; commits only on an explicit click |
| Drafting a follow-up message to a patient | 🔴 Mandatory confirmation | Physician edits + sends; never auto-sent |
| Any clinical write (note, prescription) | — | **Out of scope** — stays in the dedicated Scribe/prescription flows, unchanged |
| Choosing name / voice / activation mode | 🟣 One-time at setup | Configured once in settings |

Governing rule preserved: **the assistant can route and surface, it cannot decide.** Uncertainty escalates to a confirmation, never the reverse.

---

## 5. Legal restrictions
- **PHI to an external LLM (the amendment):** lawful only under a completed DPIA update and a GDPR Art. 9 / Law 190/2018 review; the treating-physician-own-patient scope is the justification, and the audit trail is the accountability record. Anthropic, Deepgram, and ElevenLabs are already in the DPA register (TASK-084) — the *processing* is contractually covered; the *purpose change* is what needs sign-off.
- **Spoken PHI in a shared space:** speaking patient-identifying content aloud can disclose it to third parties present. Default clinical answers to screen; spoken PHI is opt-in and physician-initiated.
- **Continuous listening:** on-device wake detection keeps pre-wake audio off-platform, staying within the existing consent posture; the visible listening indicator is mandatory, not optional.
- **Self-identification:** any assistant-generated content that could ever reach a patient (e.g. a drafted follow-up message) must read as automated-drafted, consistent with `functional-spec-en.md §2` and the patient-facing transparency rule.
- **Not clinical decision support:** answers organize existing record content; they must not cross into diagnosis/treatment suggestion (`functional-spec-en.md §10.1 ⚠️`).

---

## 6. Tech stack (Romanian)
- **STT:** Deepgram Flux, `language: 'ro'`, custom medical vocabulary — the same Romanian-accuracy testing gate as Phases 2/6 applies (the docs' #1 blocking risk).
- **TTS:** ElevenLabs Romanian voice; physician-selectable voice.
- **LLM / NLU:** Claude via `ai/client.ts` — Haiku 4.5 for intent/most turns, Sonnet 5 for synthesis.
- **Wake word:** Picovoice Porcupine (on-device WASM) — **net-new vendor**, add to the DPA-register review even though audio stays on-device.
- **Frontend:** Next.js/PWA, shadcn/ui; assistant launcher + chat panel + structured result cards; all physician-facing copy in Romanian per the Voice & Tone guide.

---

## 7. Prerequisites & open risks (gating, not decoration)
1. **Legal (PHI-to-LLM)** — DPIA update + Art. 9 review + DPA/consent-language update. Product-owner sign-off given; **legal sign-off still required before build.** Deliverable of the gate task is a decision doc, not code.
2. **Brand (Siri persona)** — a named, chatty assistant contradicts the documented "never anthropomorphize the AI / no human veneer / zero AI hype" rule (`product-vision.md § Voice`). Implementing it is a deliberate reversal that needs an explicit, recorded brand-owner decision.
3. **Romanian STT/TTS accuracy** — the product's #1 blocking technical risk; must be validated on real Romanian medical speech before relying on voice.
4. **Continuous-listening disclosure risk** — validate the screen-default + on-device-wake mitigations in a real clinic before enabling by default.
5. **No WebSocket layer yet** — duplex voice waits on / parallels Phase 6.

---

## 8. Verification
- **Isolation tests (CI-blocking):** prove the assistant agent cannot read another physician's or another practice's patients under any prompt (extends `tests/isolation/`).
- **Redaction-bypass test:** only the `authorizedPhysicianContext` own-patient path reaches the LLM raw; every other tier2 path still throws.
- **Audit test:** every tier2 read via a tool writes an `audit.access_log` row.
- **Action HITL test:** a proposed booking commits only after an explicit confirmation click; nothing writes on the agent turn alone.
- **E2E:** "what's on my schedule today", "who's overdue for recall", "summarize patient X's last visit", "book a follow-up for X next Tuesday" → correct answers + booking requires confirmation.
- **Voice E2E** on a Romanian sample; **continuous mode:** verify auto-suspend during an active Scribe visit and the persistent listening indicator.
