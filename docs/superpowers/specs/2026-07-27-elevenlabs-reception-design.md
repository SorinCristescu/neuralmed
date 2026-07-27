# ElevenLabs everywhere + single reception number + Reception tab

Date: 2026-07-27
Status: approved

## Goal

Three changes, one feature area:

1. Replace Deepgram with ElevenLabs Scribe for **all** speech-to-text — the live
   reception phone path and the doctor-facing consultation scribe / push-to-talk.
2. Collapse `whatsapp_number` + `voice_number` into a single **`reception_phone`**
   declared during onboarding and used by Twilio for both voice and WhatsApp.
3. Add a **Recepție** tab on `/account` where an admin sets the reception number
   and picks the reception voice.

The Claude reception agent, the Romanian emergency triage, the six booking tools,
RLS scoping and the audit context are **unchanged**. Only the STT vendor, the
phone-number model, and the settings surface move.

## Why ElevenLabs is a viable swap

Verified against current vendor docs (2026-07-27):

- **Scribe v2 Realtime** — WebSocket, native **μ-law 8 kHz** (exactly what Twilio
  Media Streams sends), built-in VAD/turn segmentation, ~150 ms latency,
  Romanian supported. Direct replacement for Deepgram Flux.
- **Scribe batch** — async with `webhook: true` and `webhook_metadata` for
  correlation. Same async shape the Deepgram callback pipeline already uses.
  Up to 10 h / 3 GB, word timestamps, diarization, Romanian ≤ 5 % WER.
- **Keyterm prompting** replaces the custom-vocabulary file
  (`scripts/stt-vocab-cardiology-ro.txt`).

## Architecture

Chosen: **swap the STT vendor inside the existing relay.** Rejected: handing the
whole conversation to ElevenLabs Agents — it would move the LLM, the tool loop
and patient transcripts out of our infrastructure, and would run our emergency
triage *after* a third-party model rather than before it.

```
Twilio ──► services/voice-relay
             ├─► ElevenLabs Scribe v2 Realtime   (STT)      ← replaces Deepgram Flux
             ├─► our triage (RO emergency keywords, pre-model)
             ├─► our Claude agent + 6 tools
             ├─► our DB writes (RLS + audit)
             └─► ElevenLabs TTS, per-practice voice          ← was a global env voice
```

### STT modules

| Removed | Added |
| --- | --- |
| `src/lib/stt/flux.ts` | `src/lib/stt/scribe-realtime.ts` |
| `src/lib/stt/deepgram.ts` | `src/lib/stt/scribe-batch.ts` |
| `src/app/api/webhooks/deepgram/route.ts` | `src/app/api/webhooks/elevenlabs/stt/route.ts` |

`ScribeStream` keeps the `FluxStream` interface (`send()`, `close()`, transcript
and end-of-turn callbacks) so `services/voice-relay/index.ts` changes minimally.
`src/lib/stt/dispatch.ts` keeps its role as the mode seam.

### Per-practice reception voice

The relay knows `practiceId` from the Twilio `start` frame but not the voice.
`/api/voice/turn` returns `voiceId` on the **opening turn**; the relay caches it
for the call and falls back to `ELEVENLABS_VOICE_ID` when
`practices.reception_voice_id` is null. No new lookup path, no extra Stream
parameter.

## Data model — migration 0051

```sql
ALTER TABLE tier1.practices
  ADD COLUMN reception_phone        TEXT,
  ADD COLUMN reception_phone_active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN reception_voice_id     TEXT REFERENCES tier1.voices(voice_id);

UPDATE tier1.practices
  SET reception_phone        = COALESCE(whatsapp_number, voice_number),
      reception_phone_active = (whatsapp_number IS NOT NULL);

ALTER TABLE tier1.practices
  DROP COLUMN whatsapp_number,
  DROP COLUMN voice_number;
```

`reception_phone` stays **nullable** at the DB level: ~1 487 existing practices
have no number and a `NOT NULL` constraint would fail the migration. "Required"
is enforced in the onboarding step and in the account form.

`reception_phone_active` gates routing: every `To → practice` lookup requires
`reception_phone_active = true`, so an unprovisioned number can never shadow
another practice's routing.

### Call sites to update

- `src/app/api/webhooks/twilio/whatsapp/route.ts` — `To → practice`
- `src/app/api/webhooks/twilio/voice/route.ts` — `To → practice`
- `src/inngest/send-reminders.ts` — claim filter
- `src/features/voice/server/forwarding.ts` — reads the number for GSM codes

## Onboarding

The phone field already collected in the "Adresă și contact" step **becomes the
reception number**. One number, as requested. `contact_phone` remains a separate
optional display contact editable under *Date organizație*; it is not used for
routing.

The step cannot be completed with the reception phone empty.

## Reception tab (`/account`, third tab)

Admin-gated, mirroring the existing per-doctor `VoicePreference` component:

- **Număr recepție** — editable, Romanian E.164 validation, status badge
  ● Activ / ○ În așteptare (from `reception_phone_active`).
- **Voce recepție** — gender filter → voice list from `tier1.voices`, live
  preview through the existing `/api/assistant/voice-preview`.
- **Coduri redirecționare** — the existing `ForwardingCard`, premium only.

## Activation

Two mechanisms, as approved:

1. **Manual** — a superAdmin toggle on `/platform/clients/[id]` flips
   `reception_phone_active`. Unblocks ops immediately, no Twilio dependency.
2. **Reconcile** — a nightly Inngest job lists Twilio `IncomingPhoneNumbers` and
   flags practices whose `reception_phone` is not owned by the account. Skips
   cleanly when Twilio credentials are absent (the current local state).

## Environment

Removed: `DEEPGRAM_API_KEY`, `DEEPGRAM_API_URL`, `DEEPGRAM_PTT_MODEL`,
`DEEPGRAM_PTT_LANGUAGE`, `DEEPGRAM_FLUX_MODEL`, `DEEPGRAM_FLUX_LANGUAGE`,
`DEEPGRAM_FLUX_URL`.

Added: `ELEVENLABS_STT_MODEL` (default `scribe_v2_realtime`),
`ELEVENLABS_STT_WEBHOOK_SECRET` (verifies the async batch callback).

Unchanged and already set: `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`
(now only a fallback), `ELEVENLABS_MODEL`.

## Accuracy gate — do this before deleting Deepgram

`scripts/stt-benchmark.ts` exists to measure Romanian medical transcription
accuracy. Repoint it at Scribe and run it against real consultation audio, with
the cardiology vocabulary supplied as keyterms. Only delete `src/lib/stt/deepgram.ts`
once the numbers hold. Substituting a vendor in a clinical transcription path
without a measurement is not acceptable.

## Testing

Update: `tests/unit/voice-stt-tts.test.ts`, `tests/unit/stt-deepgram.test.ts`
(renamed), `tests/unit/scribe-pipeline.test.ts`, `tests/unit/assistant-voice.test.ts`,
`tests/unit/voice-stream.test.ts`.

Add: reception-phone lookup gating (inactive number must not resolve a practice),
migration backfill correctness, reception voice falls back to env when null.

## Risks

- **Destructive migration.** Dropping `whatsapp_number` / `voice_number` is
  irreversible; verify the backfill on a copy before applying to production.
- **Clinical accuracy.** Gated by the benchmark above.
- **Twilio reconcile** adds an external dependency to a nightly job; it must fail
  soft, never flipping a working number to inactive on an API error.
