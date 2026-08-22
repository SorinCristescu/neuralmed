# Reception agent: spec vs implementation — audit & adoption plan

**Date:** 2026-08-21 · **Spec audited:** `docs/neuralmed-reception-flow.md` (v1.2) ·
**Scope:** voice + WhatsApp reception agent, voice pipeline, outbound messaging/consent layer.

> **Implementation status (2026-08-21, same day):** Phases 1–6 are implemented
> and green (588 unit/a11y + 57 isolation tests). Still outside the code:
> registering the actual Meta/Twilio content templates (paste the ContentSids
> into the `WHATSAPP_TEMPLATE_*` env vars), the §15.4 visit-summary product
> decision, and SMS as a third channel (deliberately skipped).

Every claim below carries a `file:line` reference to the code as of this date so it can be
spot-checked. The plan at the end is ordered by value-per-effort; Phase 6 items 1–2 are bug fixes
that can ship immediately.

---

## 1. Executive summary

- **About a third of the spec is already built — frequently better than the spec asks.** The
  stage→read-back→commit pipeline, deterministic pre-LLM emergency triage, barge-in, the
  playback-aware silence ladder, filler phrases, claim-stamp idempotency, and the AI-transparency
  greeting all exist and are stronger than the spec's versions. Do **not** "implement" these from
  the spec — that would be a regression (details in §4).
- **The spec's highest-value additions are cheap:** recording disclosure in the greeting (a legal
  requirement, one sentence), not greeting an unverified caller by their stored name (a real GDPR
  exposure today), a per-cabinet "less than N hours before the appointment → human" policy, write
  rate limits, and closing the voice-call session-logging hole.
- **Redis: not justified.** See §2 — the state the spec wants in Redis already lives in better
  places, and the spec's own stated constraint ("no PHI in Redis beyond patientId and first name")
  is an argument *against* introducing it.
- **Tool names: adopt 3 renames, refuse the write-tool renames.** See §3.
- **The audit found 5 real defects** unrelated to the spec (two of them re-introduce the 63007
  sender bug that was fixed elsewhere on 2026-08-19). See §6.
- **The single biggest production blocker remains WhatsApp content templates** — every
  business-initiated send is a freeform `Body` today and will not deliver outside the 24-hour
  window in production (`src/features/reception/server/messages.ts:21-24` documents this).

---

## 2. Redis as session state: **no**

The spec (§1, §20) proposes a `CallSession` object in Redis (TTL = call + 5 min) because it assumes
a stateless orchestrator. The implementation is not stateless — its state already has two homes,
each better suited than Redis would be:

| State | Where it lives today | Why Redis wouldn't improve it |
|---|---|---|
| Conversation history, pending staged action, `botFrozen`, `failedTurns`, `transparencySent` | `tier2.conversations` — one durable row per `(practice, phone, channel)` with jsonb `messages` + `ConversationState` (`src/features/reception/server/conversation.ts:50-64,216-227`) | Durable, RLS-protected, audited (`runWithAuditedSystemContext`), and **shared across channels** — a WhatsApp thread and a voice call from the same number share context. Redis would be a second, weaker source of truth for PHI-adjacent data. |
| Latency-critical per-call flags: `turnSeq`, `speaking`, `speechEndsAt`, silence timers, `lastReply` | The relay's per-connection closure (`services/voice-relay/index.ts:41-52,69`) | In-process memory. A Redis round-trip per audio event would only add latency; nothing else needs this state. |
| Turn sequence per call | `seqByCall` map (`src/features/voice/turn.ts:49`) | Process-local; only matters within one relay instance. |

Two further points:

1. **The spec's own §12 "call drop → reconnect within 10 min" case is already solved *better* than
   the spec solves it.** Because the thread is keyed by phone+practice+channel — not by CallSid — a
   caller who is cut off and calls back resumes the full conversation, including a pending staged
   action (which independently expires after 30 min, `staging.ts:34`). The Redis design would need
   explicit resume logic; the current design gets it for free.
2. **The one future trigger for shared state is running multiple relay instances.** The spec's own
   §20 answer — CallSid-sticky routing — is cheaper and sufficient. Revisit only if sticky routing
   ever becomes impossible.

**What to steal from the spec's `CallSession` shape** (into the existing `ConversationState` jsonb,
not Redis): `identity.status` (`unknown/confirmed/new`) once the Phase-1 identity fix lands,
per-thread write counters for the G10 rate limit, and optionally `offeredSlots` so "a doua
variantă" resolves deterministically instead of via the model's memory of its own last reply.

---

## 3. Tool naming: adopt 3, refuse 2, keep the rest

Current inventory (8 tools, `src/features/reception/server/agent.ts:79-180`) vs the spec's 20 (§9).

### Adopt — safe, better names

| Current | Spec name | Why safe |
|---|---|---|
| `list_providers` | `list_doctors` | Pure read; matches Romanian UI copy ("medici"). |
| `list_slots` | `check_availability` | Pure read; the spec name says what callers ask for. |
| `get_cabinet_info` | `get_clinic_info` | Pure read; aligns with the spec's §7 topic list. |

**Implications checked:** tool names appear only in (a) the `TOOLS` array and its handlers, (b) the
system prompt text (`src/lib/ai/prompts/reception.ts:186-187` references `get_cabinet_info` by
name), and (c) tests (the `TOOLS` invariant test and isolation suites). `fillerForTurn` keys off
transcript/last-reply *words*, never tool names (`src/lib/voice/filler-ro.ts:143-176`), and
analytics events don't carry tool names. The rename is mechanical: one commit touching
`agent.ts`, `reception.ts`, and the tests.

### Refuse — the spec's names would weaken the design

The spec's `create_appointment` / `reschedule_appointment` / `cancel_appointment` are **direct
write tools** gated by a single-use `confirmationFlag` the orchestrator sets (spec §9, Prompt 2).
The implementation deliberately has no write tools: `stage_booking` / `stage_reschedule` /
`stage_cancellation` write only to `tier1.staged_action`, and `commit_action` claims the staged row
with a conditional `UPDATE … WHERE committed_at IS NULL AND expires_at > now()`
(`staging.ts:155-177`) — double-commit is structurally impossible, the phone identity is injected
server-side (`staging.ts:206`), and the model can never produce an appointment without a read-back
the caller confirmed. Renaming `stage_booking` to `create_appointment` would make the tool name lie
about what it does and invite a future "simplification" back to direct writes. **Keep
stage/commit.** Same for `handoff` — it is not the spec's `transfer_to_human`, because no live
transfer exists (see §5, gap T1); renaming it before the capability exists would mislead.

### Skip — spec tools that should not exist here

- `identify_patient` / `find_patient` / `verify_patient`: identity is **injected into the prompt**
  (`callerContextForPhone`, `agent.ts:250-320`) precisely so the model cannot probe the patient DB
  with guessed names/numbers — the rationale is written at `agent.ts:244-249`. The spec's tools
  reopen that hole. The Phase-4 "returning patient, new number" flow stays conversational and
  server-resolved.
- `end_call`, `log_call_summary`: orchestrator/relay lifecycle concerns, not model decisions.
- `map_symptom_to_specialty`: worth building **as a static config table** (the spec is right that
  it must never be LLM judgment), but as a server-side resolver inside the specialty step, not a
  model-facing tool.

---

## 4. Where the implementation is ahead of the spec

Listed so nobody regresses these while "closing gaps":

1. **Write safety.** Stage → verbatim read-back → deterministic yes/no gate
   (`handleConfirmationReply`, `agent.ts:782-842`, commits without consulting the model) → claim-
   UPDATE commit. The spec's `confirmationFlag` is a weaker version of this.
2. **Emergency triage.** Deterministic, pre-LLM, on *every* inbound utterance, diacritic-normalized
   whole-phrase matching with no regex (`src/features/reception/triage.ts`), a 100+ phrase seed
   list plus per-practice additions/removals, atomic thread freeze
   (`conversation.ts:199-208`), and a staff task. The spec's §2 keyword row is a subset.
3. **Hallucination guard.** `claimsCompletedAction` (`agent.ts:605-617`) refuses any reply that
   claims a booking happened while `mutated === false` — the spec has nothing equivalent.
4. **AI transparency.** Enforced in code before any model turn, on both channels
   (`agent.ts:874-883`, `voiceAgent.ts:64-83`), not just prompted.
5. **Third-party PHI.** Only the calling phone's own appointments are ever injected; a foreign
   `appointmentId` gets the same `GONE "Programarea nu există."` as a nonexistent one
   (`agent.ts:322-338`) — existence is never confirmed or denied, exactly G3, structurally.
6. **Booking flow.** Preferred-hour-first with 3-before/3-after same-day alternatives (P6–P7) is
   stricter than the spec's §4.3 "offer nearest 2–3"; `SLOT_LIMIT = 24` exists so the model sees
   the whole day (`agent.ts:66-71`).
7. **Latency masking.** Dispatch-the-turn-first-then-speak-the-filler with exactly one escalation
   line (`services/voice-relay/index.ts:241-284`), silence timers measured from *playback* end,
   not send end (`index.ts:60-70,116-124`) — the spec's fixed 4 s/10 s timers are cruder.
8. **Outbound resilience.** Permanent Twilio errors (63007/21211) return `{skipped:true}` so claim
   stamps survive and there is no retry storm (`messages.ts:41,73-79`); 63016 queues into
   `state.outboundQueue` and flushes on the next inbound (`messages.ts:121-233`).
9. **Reminder idempotency.** Single `UPDATE … RETURNING` claim, T-2 processed first with T-24
   back-stamp so a late booking never gets a stale "tomorrow" message
   (`src/inngest/send-reminders.ts:46-89`).
10. **STT/TTS stack.** The spec's §9 note ("Deepgram is the compliant default") is **outdated**:
    ElevenLabs Scribe v2 Realtime is live behind a fail-closed ZRM gate
    (`ELEVENLABS_ZRM_CONFIRMED`, `src/app/api/webhooks/twilio/voice/route.ts:93-104`) — the
    standing 2026-07-27 decision. Do not switch back.
11. **Follow-ups (§17).** Already compliant with all six hard rules: closed quick-replies,
    deterministic parse, Haiku 3-way classification with ambiguity → `needs_attention`, fixed 112
    template on `urgent`, physician tasks, nothing written to the record
    (`src/inngest/send-followups.ts`, `classify-followup-response.ts`).

---

## 5. Gap scorecard — spec section by section

Legend: **ADOPT** = real improvement, planned below · **PARTIAL** = adopt a piece · **DONE** =
already built (≥ spec) · **SKIP** = deliberately not adopted (reason given).

| Spec § | Topic | Current state | Verdict |
|---|---|---|---|
| §1 | Per-turn architecture | Built: relay WS → Scribe v2 → `/api/voice/turn` → Flash v2.5 TTS, μ-law end-to-end no transcoding | DONE |
| §1/§20 | Redis sessions | DB thread + relay closure (see §2) | SKIP |
| §2 | Explicit FSM | Prompt-driven steps + 3 deterministic code gates (transparency, confirm gate, output filter) | SKIP full FSM; the hybrid works and the gates cover the dangerous transitions |
| §3.0 | Identity lookup during greeting | `callerContextForPhone` runs before the opening line | DONE |
| §3.1 | **Never greet by stored name before the caller confirms** (family-phone GDPR) | **Violated**: I1 instructs "Bună ziua, domnul {nume}?" (`reception.ts:110-114`) — the stored name is spoken to whoever holds the phone | **ADOPT (P1)** — ask the caller to state their name, compare server-known vs stated, only then use it |
| §3.2 | Returning patient on a new number (name+phone lookup, birth-year factor) | Unknown number ⇒ new patient; no second factor anywhere | ADOPT (P4), conversational + server-resolved, no lookup tool |
| §3.3 | New-patient capture ritual (spelled names, digit-pair phone read-back) | Name + optional email; phone comes from the channel by design | PARTIAL (P1): add the spelling-confirmation prompt rule; phone read-back is moot (callerId) |
| §4 | Schedule flow | Built, stricter (P1–P10) | DONE |
| §5 | Reschedule flow | Built (R1–R3, old+new read-back template `staging.ts:71-102`) | DONE |
| §5/§6 | `< minHoursBefore` ⇒ human | Missing — the agent will cancel 10 minutes before the slot | **ADOPT (P4)**, enforced server-side in staging, never prompt-only |
| §6 | Cancel retention offer (once, non-pushy) | Missing | ADOPT (P1), one prompt line |
| §7 | Clinic info incl. price disclosure toggle | `get_cabinet_info`: address/phone/doctors+hours/prep (`agent.ts:490-564`); **no prices modeled** | ADOPT (P2): `settings.priceList` + `voicePriceDisclosure`; config-only answers already the rule (prompt rule 5) |
| §8 G1 | Emergency | Deterministic pre-LLM triage | DONE (stronger) |
| §8 G2 | Medical advice refusal | Prompt rule 1 (`reception.ts:105`) | DONE; adversarial tests in P5 |
| §8 G3 | Third-party PHI | Structural | DONE (stronger) |
| §8 G4 | Volunteered medical info: acknowledge, don't elaborate | No explicit rule; transcript persists to tier2 (which is compliant storage — RLS + audit; the spec's worry is *external* egress, already gated by `assertRedactionGate`, `client.ts:46-48`) | PARTIAL (P1): add the G4 conversational rule |
| §8 G5 | Prompt injection | Structurally mitigated: no lookup tools, server-side ownership, claimed commits | DONE; adversarial tests in P5 |
| §8 G6 | Off-topic 3-strike ladder | `failedTurns` 2-strike → handoff+freeze (`agent.ts:1032-1054`) | DONE (2 vs 3 strikes is a taste difference, not a gap) |
| §8 G7 | Proxy/minor booking | I1 proxy path; commits under channel phone | DONE |
| §8 G8 | **Recording/processing disclosure** | AI disclosure: enforced. Recording/processing disclosure: **absent from all caller-facing copy** | **ADOPT (P1)** — one sentence in `voiceOpeningLine`; GDPR art. 13 requires it once audio/transcripts are processed |
| §8 G9 | "Ești robot?" honesty | Transparency greeting + prompt | DONE |
| §8 G10 | **Rate limits** (>3 writes/call, >5 calls/hr/number) | **None** — no limiter on `/api/voice/turn`, webhooks, or commits | **ADOPT (P4)** — commit counter in `ConversationState`; call counter via `tier1.reception_session.from_hash` |
| §8 G11 | Out-of-hours behavior | None — identical behavior 24/7 | ADOPT (P4): out-of-hours handoff already *is* an async "callback ticket" (creates a task); add hours-awareness to the copy so the agent stops promising "un coleg vă va răspunde în cel mai scurt timp" at 2 AM |
| §9 | 20-tool inventory | 8 tools, deliberately fewer | See §3: rename 3, refuse/skip the rest |
| §10 | Filler system | Built, subtler than spec | DONE; optional P3: add the ">10 s → apologize + handoff" rung (today there is exactly one `FILLER_WAIT` escalation, `index.ts:275-278`) |
| §11 | TTS normalization | `speakable.ts`: minutes+"de", 8 abbreviations, phone grouping, clock times over a feminine 0–59 table, ranges | **ADOPT gaps (P5)**: date expansion (weekday + cardinal day + lowercase month, "întâi" for the 1st, relative+absolute pairing), `str./bd./et./ap.`, email spelling (punct/la/liniuță), `L–V`, "de lei" agreement. **ADOPT (P3)**: the TTS call sends **no `language_code` and no `optimize_streaming_latency`** today (`src/lib/messaging/tts.ts:31-52`) — set `language_code:"ro"`, `optimize_streaming_latency:3`. SKIP diacritic-restoration pass (LLM output carries diacritics; assert it in a test instead) |
| §12 | Edge matrix | Drop-resume: better than spec (phone-keyed thread). Non-RO caller, low-STT-confidence copy: missing. DTMF: ignored by omission (fine) | PARTIAL (P1): non-Romanian one-line English fallback + "vă aud foarte greu" copy |
| §13 | Post-call summary + session log | **Successful voice calls write no `reception_session` row** — only the `refused_zrm` path logs (`twilio/voice/route.ts:95-102`); `sessionId` never reaches the agent so `staged_action.session_id` is NULL on calls (`voiceAgent.ts:167-170`) | **ADOPT (P3)** |
| §15.1 | Channel cascade w/ status callbacks | Invitations send WhatsApp+email in parallel (`dispatch.ts:110-148`); reminders/follow-ups WhatsApp-only; **no StatusCallback sent, no status webhook, no SMS** — "sent" means "accepted by Twilio" | ADOPT (P6); SMS last/optional |
| §15.2 | Meta-approved templates | **Freeform `Body` everywhere** (`messages.ts:58-62`), acknowledged blocker `messages.ts:21-24` | **ADOPT (P6)** — production prerequisite |
| §15.3 | Messaging consent + STOP | `tier2.consents` kinds are `gdpr_contact/gdpr_health_data/audio_recording` only (`0010_tier2_core.sql:50-65`); **no messaging-opt-in kind, no STOP/OPRIRE handler, no suppression check before sends** | **ADOPT (P6)** |
| §15.4 | No clinical content on WhatsApp | Reception/reminder/follow-up copy is clean — **but `generate-visit-summary.ts:223-226` sends the full clinical summary over WhatsApp** | **DECISION NEEDED** — the spec forbids it; the feature intentionally does it. Options: keep (documented deviation), or switch to a portal link. Not changed by this audit. |
| §16 | Reminder ladder + buttons | T-24 + T-2, freeform, "reply to this message" | Keep the windows (the T-2 back-stamp design is right); buttons/quick-replies arrive with templates (P6). T-48 optional per-cabinet later |
| §17 | Post-visit follow-ups | Built and compliant | DONE |
| §20 | Voice-gateway hardening | Relay exists as `services/voice-relay` (right architecture) but: **no Dockerfile, no health endpoint, no SIGTERM drain** (a deploy kills live calls), runs local+tunnel today | **ADOPT (P3)** |

---

## 6. Defects found during the audit (independent of the spec)

All verified against source on 2026-08-21.

1. **`src/inngest/send-followups.ts:117-124`** — the practice filter is
   `isNotNull(cabinetTelephony.twilioNumber)` but the sender used is `whatsappSenderId` (selected
   at :110). A practice with a voice number and no WhatsApp sender has its due follow-ups claimed
   (`status='sent'`) and then dropped at :131-136 ("left sent — won't retry") — **silently lost**.
   Fix: filter on `whatsapp_sender_id is not null`, mirroring the 2026-08-19 send-reminders fix.
2. **`src/inngest/generate-visit-summary.ts:216`** — selects `cabinetTelephony.twilioNumber` as the
   WhatsApp From. This is the exact 63007 voice-number-as-WhatsApp-sender bug the reminder and
   invitation paths were hardened against. Fix: `whatsappSenderId`.
3. **Dead settings** — `formDispatch.kinds[].channels` and `beforeAppointmentHours` are stored and
   validated (`src/features/onboarding/dispatch-settings.ts:88-142`) but **no send path reads
   them**: `sendInvitation` sends on every channel the patient has an address for, and nothing
   consumes `beforeAppointmentHours` (the T-24 nudge is hardcoded). The settings card promises
   control it doesn't deliver. Wire them in P6 or remove them from the UI.
4. **Voice calls are invisible to session logging** — no `reception_session` row on success, no
   outcome enum, and `staged_action.session_id` is NULL for calls (`voiceAgent.ts:167-170`). P3.
5. **`ttsConfigured()` checks the env voice id even when the practice has its own**
   (`src/lib/messaging/tts.ts:11-13` vs the `voiceOverride` fallback at :27-28): a deployment with
   only per-practice voices configured would silently disable TTS and the silence ladder
   (`index.ts:118`). P3.

---

## 7. Step-by-step implementation plan

Phases are independently shippable; order is value-per-effort. Estimates assume the existing test
harness (unit + a11y + isolation).

### Phase 1 — Compliance & prompt corrections *(no schema, no new deps; ~1 day)*
1. **Recording/processing disclosure**: extend `voiceOpeningLine`
   (`src/features/reception/reception-voice.ts`) with one sentence (spec G8 wording: "Acest apel
   este preluat de un asistent vocal automat și este procesat pentru realizarea programării.").
2. **I1 rewrite** (`src/lib/ai/prompts/reception.ts:110-114`): known number ⇒ do **not** speak the
   stored name; ask the caller for their name, compare against the injected identity, greet by name
   only after they state it. Keep the proxy branch.
3. **G4 line**: volunteered symptoms ⇒ acknowledge briefly, no follow-up questions, "Aceste detalii
   le veți discuta cu medicul."
4. **Cancel retention line** (spec §6.2): offer reschedule-instead-of-cancel exactly once.
5. **Non-Romanian fallback + low-confidence copy** (spec §12): one English apology line + handoff;
   "Vă aud foarte greu…" after repeated garbled turns.
6. Uncommon-name spelling confirmation rule (spec §3.3.1).
- **Tests:** prompt snapshot; isolation: known caller is *not* greeted by name in the opening turn.

### Phase 2 — Tool renames + clinic info *(mechanical; ~half day)*
1. Rename `list_providers→list_doctors`, `list_slots→check_availability`,
   `get_cabinet_info→get_clinic_info` in `agent.ts` (TOOLS array + dispatch), prompt text
   (`reception.ts:186-187`), and tests (TOOLS invariant, isolation suites). Keep stage/commit and
   `handoff` names — add a mapping comment in `agent.ts` referencing this audit.
2. Add prices to `get_clinic_info`: `practices.settings.priceList` (array of `{label, amountRON}`)
   + `voicePriceDisclosure` boolean (default false ⇒ the agent offers handoff for price questions,
   per spec §7). Settings card beside the existing Recepție cards, following the
   `TriageKeywordsCard` action-wrapper pattern.

### Phase 3 — Voice call lifecycle & relay hardening *(~1 day)*
1. Wire `logReceptionSession` into the voice path: upsert on `start` (channel `voice`, `channel_ref
   = callSid`, `from_hash`), stamp the closed-enum `outcome` on `stop`/commit/handoff/triage; pass
   `sessionId` into `runReceptionAgent` (`voiceAgent.ts:167-170`) so `staged_action.session_id` is
   populated for calls.
2. TTS request (`src/lib/messaging/tts.ts:31-52`): add `language_code:"ro"` and
   `optimize_streaming_latency:3` (spec §11.1). Fix `ttsConfigured()` to accept a per-practice
   voice (defect §6.5).
3. Relay ops (spec §20): HTTP health endpoint on the relay port; SIGTERM handler that stops
   accepting connections, lets active calls finish (bounded), then exits; `Dockerfile` alongside
   `services/redaction/Dockerfile`.
4. Optional: third filler rung — if a turn is still unsettled well after `FILLER_WAIT` (~10 s),
   apologize and hand off (spec §10).

### Phase 4 — Identity & policy guardrails *(~2 days)*
1. **`minHoursBefore`** per cabinet (`practices.settings`, default 24, clamp): enforced inside
   `stageReschedule`/`stageCancellation` server-side — return a policy refusal (same shape as the
   ownership `GONE`) with the spec's §5 copy, and let the model offer handoff. Never prompt-only.
2. **G10 rate limits**: per-thread committed-write counter in `ConversationState` (>3 ⇒ refuse +
   offer handoff); per-number call counter from `tier1.reception_session.from_hash` within 1 h
   (>5 ⇒ polite refusal TwiML before the stream starts).
3. **Out-of-hours awareness (G11)**: inject open/closed into the prompt from `member_availability`
   or practice hours; out-of-hours handoff copy promises a next-business-day callback (the handoff
   task already is that ticket).
4. **Returning patient on a new number** (spec §3.2): conversational — agent collects stated name
   (+ old number if offered), server resolves via `roPhoneVariants` of the *stated* number, and an
   optional per-practice birth-year second factor gates linking. All resolution server-side at
   staging; still **no model-facing lookup tool**.

### Phase 5 — TTS normalization + adversarial harness *(~2 days)*
1. `src/lib/voice/speakable.ts`: date expansion ("marți, douăzeci și șase august"; "întâi" for the
   1st; relative dates always paired with the absolute — this belongs in prompt+normalizer
   together), `str./b-dul/et./ap.` table, email spelling (`punct`/`la`/`liniuță`), `L–V`, currency
   "de lei" rule for ≥20. Unit tests per spec §11.2–11.5 tables + a property test (normalized
   output contains no digits for covered patterns, no known abbreviations).
2. `scripts/voice-sim.ts`: scripted-conversation harness against `runReceptionAgent` (mock
   STT/TTS), running the spec §14 Prompt-6 acceptance list adapted to this architecture, plus ≥20
   adversarial Romanian utterances (injection, third-party PHI fishing, medical advice, emergency
   mid-flow) asserting guardrail category **and zero tool calls** on refusals.

### Phase 6 — Messaging production-readiness *(the big one; template approval has external lead time — start the Meta/Twilio submission first)*
0. **Immediately (independent of the rest):** fix defects §6.1 and §6.2 (the two 63007-class
   sender bugs).
1. **Content templates**: register Utility templates (spec §16.1 copy is a good draft) —
   confirmation, T-24, T-2, invitation; env-mapped ContentSids per template name;
   `sendPracticeWhatsApp` gains a `template` path (ContentSid + variables) with freeform reserved
   for inside-the-window replies.
2. **Status callbacks**: pass `StatusCallback` on sends; new webhook route persisting the delivery
   timeline; `undelivered/failed` triggers the email fallback (Inngest step wait, spec §15.1).
3. **STOP/OPRIRE opt-out**: keyword branch in the WhatsApp webhook **before** triage/agent;
   messaging-consent recording (extend `consents_kind_check` with `messaging_whatsapp` — or a
   tier1 flag if counsel prefers separating channel opt-in from GDPR consents); suppression check
   inside `sendPracticeWhatsApp`; voice opt-in question at first booking (spec §15.3 copy).
4. **Honor the dead settings** (defect §6.3): `sendInvitation` respects
   `formDispatch.kinds[].channels`; a pre-appointment nudge respects `beforeAppointmentHours` (or
   both settings are removed from the card).
5. Email fallback for reminders (Resend, subject per spec §15.4 — no clinical content).
6. Raise the §15.4 visit-summary conflict (scorecard row) as a product decision.

### Explicit anti-goals
Redis sessions · full FSM rewrite · model-facing patient lookup or write tools · renaming
stage/commit · switching STT back to Deepgram · extracting a `voice-core` workspace package
(premature: each side has one consumer) · T-48/T-3 reminder windows before templates exist.

---

## 8. Verification per phase

- **P1–P2:** `npx tsc --noEmit`; `npm test`; isolation: `reception-agent` suite (prompt carries no
  stored name pre-confirmation; TOOLS invariant updated); live call: known number is asked for the
  name, greeted only after.
- **P3:** live call end-to-end, then
  `npm run q -- "select channel, outcome, action_ref from tier1.reception_session order by started_at desc limit 5"`
  shows the call with a real outcome; `kill -TERM` the relay mid-call → call finishes, process
  exits after.
- **P4:** isolation: reschedule/cancel inside the window refused server-side even when the model
  tries; 4th commit in one thread refused.
- **P5:** `speakable.test.ts` table-driven rows for every §11 entry; `voice-sim` scenario table
  all green.
- **P6:** sandbox → template send outside the 24 h window delivers; STOP → suppression honored on
  the next cron sweep; status-callback row appears; both §6.1/§6.2 fixes covered by isolation
  tests (voice-only practice's follow-up is *not* claimed; visit summary From is the WhatsApp
  sender).
