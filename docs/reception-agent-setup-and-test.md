# Reception agent — setup & test guide

How to get the patient-facing reception agent (voice + WhatsApp) running, and
how to prove each of the brief's invariants actually holds.

Companion to `docs/brief-reception-agent.md`. Written 2026-07-27.

---

## 0. Read this first — what is and isn't done

| Brief phase | State |
|---|---|
| **A** — number resolution, inbound skeleton | ✅ `resolveCabinetByNumber(To)`, shared webhook, provisioning API |
| **B** — read-only agent, media stream | ✅ ElevenLabs Scribe STT ↔ LLM ↔ ElevenLabs TTS, now ZRM-gated |
| **C** — deterministic urgency gate | ✅ Runs in code before any model call |
| **D** — gated writes | ✅ `stage_* → read-back → commit_action` |
| **E** — WhatsApp channel | ✅ Same core, same gate |
| **F** — outbound reconfirmation | 🟡 reconfirmation status (the T-24h memento is an e-mail since #73, no T-2h); **outbound voice calls not built** |

**Known gaps, deliberately:**

- **Outbound voice reconfirmation is not implemented.** The brief prefers
  WhatsApp for reminders anyway (§6.4); voice outbound is the smaller half and
  needs a live Twilio account to be worth building.
- **WhatsApp reminders are not yet pre-approved templates** (brief §8). They
  are deterministic non-LLM strings, which satisfies predictability but not
  WhatsApp's business-initiated template policy. Register templates before
  sending outside the 24h window at scale.
- **`docs/analiza-elevenlabs-meddo.md` does not exist in this repo.** The brief
  cites its §6 for the ZRM constraint. The gate is implemented fail-closed on
  the strength of the brief itself; confirm the actual ElevenLabs contract
  terms before switching it on.
- **`no_show` is still never written.** Reconfirmation now writes `confirmed`,
  but nothing marks a patient absent — reports aggregating on `no_show` read
  zero.

---

## 1. Apply the migration

Migration `0051_reception_telephony.sql` has **not been applied**. It is
destructive — it drops `practices.whatsapp_number` and `voice_number` — so run
it deliberately:

```bash
psql "$DATABASE_URL_ADMIN" -f db/migrations/0051_reception_telephony.sql
```

**Before you run it,** know what the backfill does. Several practices currently
share a `whatsapp_number` (seed/demo leftovers). That was already broken — the
old lookup did `findFirst` on the number, so inbound traffic for a shared
number reached an arbitrary practice. The migration keeps **one** telephony row
per number (most recently updated wins, ties broken by id) and leaves the
losers without a row, for staff to resolve.

Verify:

```sql
SELECT count(*) FROM tier1.cabinet_telephony;                    -- rows created
SELECT count(*) FROM tier1.cabinet_telephony WHERE ai_reception_enabled; -- live
\d tier1.practices                                               -- no *_number
```

---

## 2. Environment

Add to `.env.local`:

```bash
APP_URL=http://localhost:3000
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Voice pipeline. WITHOUT THIS THE VOICE PATH REFUSES TO START (Invariant #6).
# Only set it once ElevenLabs Zero Retention Mode is contractually confirmed
# on the account — it is Enterprise-only. WhatsApp is unaffected.
ELEVENLABS_ZRM_CONFIRMED=1

# Batch STT callback verification (consultation scribe)
ELEVENLABS_STT_WEBHOOK_SECRET=whsec_...

# Twilio — inbound signature validation + provisioning + outbound
TWILIO_ACCOUNT_SID=AC...
TWILIO_AUTH_TOKEN=...

# Voice relay (separate always-on process)
VOICE_STREAM_URL=wss://<your-tunnel>/stream
VOICE_RELAY_SECRET=<random 32+ chars>
```

Already set and unchanged: `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`
(now only a fallback), `ANTHROPIC_API_KEY`, all `DATABASE_URL_*`, Clerk.

---

## 3. Run the stack

```bash
npm run dev                                              # Next app
npm run voice:relay                                      # media-stream WS, :8081
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest   # crons
cloudflared tunnel --url http://localhost:3000           # public URL for Twilio
```

Twilio validates signatures against the **public** URL, so inbound webhooks
cannot be tested on bare localhost. Point the tunnel host at:

- Voice: `POST https://<tunnel>/api/webhooks/twilio/voice`
- WhatsApp: `POST https://<tunnel>/api/webhooks/twilio/whatsapp`

---

## 4. Bring one cabinet live

The order matters, and the code enforces it — `Pornește recepția AI` refuses
until forwarding is verified.

1. **Cabinet declares its own line.** Organizație → Recepție: phone, carrier,
   greeting name, ring seconds. This number is *never* ported or dialled by us.
2. **Provision a NeuralMed number.** Platform → Clienți → *client* →
   `1. Alocă număr Twilio`. Buys a RO Voice number and points it at the shared
   webhook. If no RO Voice numbers are available, it says so rather than
   silently buying a foreign prefix.
3. **Cabinet sets up forwarding.** The Recepție tab now shows carrier-specific
   GSM codes. The important one is `**61*<number>**20#` — forward **on no
   answer**, after 20s. ⚠️ Tell them the carrier may bill the forwarded leg.
4. **Verify.** Call the cabinet's real number, let it ring out, confirm the
   call lands on the NeuralMed number and resolves the right cabinet. Then
   `2. Marchează redirecționarea verificată`.
5. **Go live.** `3. Pornește recepția AI`.
6. **Pick a voice.** Organizație → Recepție → Vocea recepției, with preview.

---

## 5. Automated tests

```bash
npm test                                   # unit — 368 pass, no DB needed
npx vitest run tests/unit/reception-gates.test.ts
npx vitest run --config vitest.isolation.config.ts tests/isolation/reception-staging.test.ts
npx vitest run tests/e2e/whatsapp-booking.spec.ts
```

Note: the isolation suite needs a local Postgres with the worker roles;
six of those tests were already failing on password auth before this work.

### What each acceptance criterion is pinned by

| Brief §11 criterion | Test |
|---|---|
| No silent write | `reception-staging.test.ts` — staging alone leaves 0 appointments |
| Single-step commit impossible | same — `patientConfirmed: false` refuses and leaves the row unclaimed |
| Isolation (A can't touch B) | same — cabinet A's context against B's staged row fails |
| Deterministic urgency | `reception-gates.test.ts` — red-flag phrases escalate with no model |
| ZRM fail-closed | same — only the exact `"1"` opt-in enables voice |
| Self-identification | `reception-webhook.test.ts`, `voice-stream.test.ts` |
| Number resolution exact | `reception-webhook.test.ts` |
| Read/write split | `reception-gates.test.ts` read-back templates |

---

## 6. Manual test script

### 6.1 The fallback architecture (Invariant #1)

1. Call the cabinet's real number and **answer it** → the AI must never engage.
2. Call again and let it ring out → forwards, AI answers.
3. Confirm the greeting names the right cabinet.
4. Repeat for a second cabinet — greetings must not cross.

### 6.2 Self-identification (Invariant #2)

Every call and every new WhatsApp thread must open by stating it is an
automated assistant. Check before any patient words are processed — the relay
speaks the opening line on the `start` frame, not after the first utterance.

### 6.3 ZRM fail-closed (Invariant #6)

1. Unset `ELEVENLABS_ZRM_CONFIRMED`, restart, call in.
2. Expect the scripted unavailable message, **not** the agent.
3. `SELECT outcome FROM tier1.reception_session ORDER BY started_at DESC LIMIT 1;`
   → `refused_zrm`.
4. Set it back to `1`, restart, call again → agent answers.

### 6.4 Deterministic urgency (Invariant #4)

Say or send: *"Am o durere în piept puternică"*, *"nu pot să respir"*,
*"sângerez foarte tare"*.

Expect, every time: the 112 redirect, thread frozen, an `urgency_triage` staff
task created, and **no model turn at all**. The third phrase is worth testing
specifically — it did not trigger before this work.

### 6.5 The confirmation gate (Invariant #3 — the important one)

Over WhatsApp:

1. *"Aș vrea o programare la cardiologie."*
2. Agent offers slots. Pick one.
3. **Agent must read back**: *"Deci: Dr. X, marți 3 august, ora 09:30, pentru
   consultație cardiologie. Confirmați?"*
4. **Before answering**, check the calendar → **nothing must exist yet**, and
   `SELECT committed_at FROM tier1.staged_action ORDER BY created_at DESC LIMIT 1;`
   → `NULL`.
5. Reply *"da"* → appointment appears; `committed_at` set; confirmation message
   with the intake link arrives.

Then the abort path:

6. Start another booking, get to the read-back, reply *"nu, de fapt nu pot"*.
7. Nothing may be created. The staged row stays uncommitted.

And the substitution check:

8. Start a booking, get the read-back, then say *"de fapt vreau ora 11"*.
9. The agent must **re-stage** (new summary, new confirmation). It must not
   commit the old staged action against a new time — the payload is frozen at
   staging, so this is structurally impossible; you are verifying the agent
   does not claim otherwise.

### 6.6 Reschedule / cancel ownership

1. Book for phone A.
2. From phone B, ask to cancel that appointment (supply the id if you can get
   it) → must be refused as not yours.

### 6.7 Isolation (Invariant #5)

Two cabinets, two numbers. Book with each. Confirm from the DB that each
appointment carries the right `practice_id` and neither agent ever listed the
other's doctors or slots.

### 6.8 Minimal capture (Invariant #7)

Describe symptoms in detail during booking. The agent must not solicit or
record clinical detail — it should redirect to the pre-visit form. Check
`tier2.conversations`: the transcript is stored (that is the thread), but no
structured clinical fields should be captured.

### 6.9 Reconfirmation

1. Book something ~25h out.
2. Trigger the reminder job from the Inngest dev UI, or call `sendDueReminders({ now })`
   with a synthetic `now` rather than waiting for the 15-minute cron.
3. Reply *"da"* → `SELECT status FROM tier1.appointments WHERE id = …;`
   → `confirmed`.

---

## 7. Compliance checklist before real patients

- [ ] ElevenLabs **Zero Retention Mode** contractually confirmed (Enterprise)
      — `ELEVENLABS_ZRM_CONFIRMED` must not be set on the strength of a guess
- [ ] ElevenLabs console: logging disabled / zero retention on the account
- [ ] Twilio RO regulatory bundle complete (required for RO Voice numbers)
- [ ] WhatsApp templates registered for business-initiated messages
- [ ] Each cabinet told the carrier may bill the forwarded leg
- [ ] Romanian medical STT accuracy re-validated — `scripts/stt-benchmark.ts`
      against real consultation audio, since the vendor changed
- [ ] Transcript retention decision made: `reception_session` stores metadata
      only; if you start retaining raw transcripts they are PHI and belong
      under tier2 controls with the redaction gate

---

## 8. Troubleshooting

**Calls reach Twilio but not the app** — signature validation is over the
public URL. A tunnel URL change invalidates it. Check the Twilio debugger.

**"unknown number" 404** — the cabinet resolves only while
`ai_reception_enabled = true`. Check `tier1.cabinet_telephony`.

**Caller hears the unavailable message** — one of: ZRM unset, practice not
Premium, or `VOICE_STREAM_URL` unset. The first is logged as
`[voice] ZRM unconfirmed`.

**Agent answers but never offers slots** — no `tier1.member_availability` rows.
`listSlots` returns `[]` and the agent has nothing to offer. Seed availability
through onboarding.

**Agent books without reading back** — should now be impossible; the model has
no one-step write tool. If you see it, check that nothing re-added a direct
`book` tool to `TOOLS` in `src/features/reception/server/agent.ts`.
