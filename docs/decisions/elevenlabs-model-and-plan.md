# Decision: ElevenLabs model selection, subscription tier, and retention posture

**Status: IMPLEMENTED (code) / PARTIALLY DONE (commercial).** The model and
metering changes below are in `main`. The account moved Starter → **Creator
($22/mo) on 2026-08-19**. Two commercial items remain, neither a code change:
confirming usage-based overage billing is switched on (§4), and signing the
ElevenLabs DPA (§5).

Supersedes nothing. Extends `docs/superpowers/specs/2026-07-27-elevenlabs-reception-design.md`
(the Deepgram → ElevenLabs migration), which chose the vendor but did not
re-examine model selection afterwards.

---

## 1. Context

Three features run on ElevenLabs, all through raw `fetch`/`ws` (no SDK):

| Feature | STT | TTS | Latency budget |
|---|---|---|---|
| Reception (Twilio media stream) | `scribe_v2_realtime`, μ-law 8k, VAD commit | streamed → `ulaw_8000` | **< 1.5 s/turn** |
| Physician assistant | `scribe_v2` batch sync (push-to-talk) | full-file `mp3_44100_128` | none (async UI) |
| Visit scribe | `scribe_v2` batch async + signed webhook | — | 30 min end-to-end |

After the July migration every TTS path inherited a single `ELEVENLABS_MODEL`
env var defaulting to `eleven_multilingual_v2`. That was never revisited
against the model lineup, and it is the wrong default for exactly one of the
three paths — the one with a hard latency budget.

## 2. Model selection

Verified against `elevenlabs.io/docs/models`, August 2026. Romanian is
supported by every model named here.

### Decision: split the TTS model by latency budget

- `ELEVENLABS_TTS_MODEL_REALTIME` = **`eleven_flash_v2_5`** — reception stream only.
- `ELEVENLABS_MODEL` = **`eleven_multilingual_v2`** — assistant, landing page, `gen:voice`.

**Why Flash for the phone — measured, not assumed.** Streaming first-byte
latency on the real account (Creator, from Bucharest, `ulaw_8000`, a 72-char
Romanian greeting, 3 interleaved runs):

| Model | First byte (warm) | Full render |
|---|---|---|
| `eleven_flash_v2_5` | **~155–165 ms** | ~250 ms |
| `eleven_multilingual_v2` | **~1,000–1,100 ms** | ~1,050 ms |

**~850 ms per turn.** This reframes the change from an optimization to a bug
fix: the turn budget is 1.5 s, and it must also absorb Scribe (~150 ms), the
Claude agent turn (up to 8 tool round-trips at `maxTokens: 1024`), and two
network hops. At ~1 s of TTS first-byte alone, multilingual v2 was consuming
roughly **70% of the entire budget** before the agent had said anything — the
reception path was very likely over budget on every turn since the July
migration. Flash also costs **50% less per character**, on the
highest-character-volume path in the product.

First-byte is the number that matters here, not full render: `synthesizeUlawStream`
forwards chunks to Twilio as they arrive, so the caller starts hearing audio at
first byte.

**Why the number-normalization caveat does not bite us.** Flash v2.5 does not
normalize numbers by default — "09:40" would be read as digits. This is a
non-issue here *only* because `speakableRo()` (`src/lib/voice/speakable.ts`)
already rewrites times as "nouă și patruzeci" and dictates phone numbers
digit-by-digit before the text reaches TTS. **If that normalization is ever
removed, this decision must be revisited**, because the failure mode is a
receptionist misreading an appointment time to a patient.

**Why multilingual v2 stays everywhere else.** Those paths render to a file and
play it back; latency is invisible and quality is the only axis that matters.

### Rejected: `eleven_v3` / `eleven_v3_conversational`

v3 caps at 5,000 characters and is tuned for expressive delivery — audiobooks,
characters, emotional dialogue. `eleven_v3_conversational` is ~280 ms, nearly
4× Flash, buying expressiveness a clinical receptionist has no use for. A
medical receptionist should sound clear and neutral, not dramatic.

### Rejected: ElevenLabs Agents / "Speech Engine"

The 2026-07-27 spec rejected the packaged agent product and that reasoning
stands unchanged: it moves the LLM, the tool loop, and — decisively — **emergency
triage** onto a third-party model we do not control or version. `triage-keywords-ro.ts`
exists because a Romanian caller describing chest pain must be escalated
deterministically, not at the discretion of a vendor's model release.

Secondary point: at $0.08/min plus LLM passthrough it is also *more* expensive
than the à-la-carte stack at our volume. The commercial case never got as far
as mattering, but it does not rescue the architectural one.

### Account smoke test (2026-08-19, Creator)

A synthesize-then-transcribe round-trip on the live account, to confirm both
halves work on the new plan before a pilot depends on them:

- TTS `eleven_flash_v2_5` → 200, Romanian, `ro` among 32 languages.
- STT `scribe_v2` (sync) returned the phrase verbatim **with diacritics**:
  `"Pacientul prezintă fibrilație atrială și hipertensiune arterială"` — including
  two terms from `CARDIOLOGY_KEYTERMS_RO`. `scribe_v1` matched it.

Note `GET /v1/models` enumerates **TTS models only**; Scribe does not appear
there and its absence means nothing. Verify STT access with a real request, as
above. The workspace API key is also scoped without `user_read`, so
`GET /v1/user/subscription` returns 401 — correct least-privilege, but it means
plan limits cannot be read back programmatically and must be checked in the
dashboard.

### Kept: Scribe v2 / Scribe v2 Realtime

Both remain optimal. Realtime is natively μ-law 8 kHz, which is why the relay
has **zero transcode hops** in either direction. Batch Scribe v2 is documented
at **≤5% WER on Romanian** — the accuracy gap in the scribe is domain
terminology, not the acoustic model, which is what §3 addresses.

## 3. Keyterm biasing (implemented)

`scripts/stt-vocab-cardiology-ro.txt` held ~216 Romanian cardiology terms and
was never wired into the live pipeline — it existed only as a benchmark input,
while `ScribeChunkJob.keyterms` sat plumbed-but-unused.

It is now `src/lib/stt/keyterms-ro.ts` (`CARDIOLOGY_KEYTERMS_RO`), passed on
every batch chunk by `dispatchTranscription`. It had to become a module rather
than stay a text file: the dispatcher runs inside a serverless function, and
only files in the module graph are bundled — `readFileSync("scripts/…")` works
in dev and throws `ENOENT` in production. The benchmark now imports the same
module, so the two cannot drift; `--vocab <file>` still overrides for
experiments.

Cost: +$0.05/h on top of $0.22/h. Limits: batch accepts 1000 terms × 50 chars
(we use 216, longest 37). **Realtime Scribe allows only 50 terms × 20 chars**,
so this list must not be reused on the reception stream without trimming.

### Keyterms are specialty-scoped, and default to none

The list is cardiology because it was written for the cardiology pilot
practice — the same reason `starters/index.ts` says "Cardiology first (pilot
practice)". `tier1.specialty` holds **~70 active codes**, so cardiology is one
specialty out of seventy, not a default.

Biasing is not free in either direction: a term list the speaker will never say
pushes the decoder toward acoustically-near substitutions, and bills $0.05/h
for the privilege. Sending cardiology terms into a dermatology or diabetes
consultation is actively worse than sending none. So `keytermsForSpecialty()`
returns a list only for `cardiologie` / `cardiologie_pediatrica`; every other
specialty gets `undefined` and the parameter is omitted, leaving plain
`scribe_v2` at its ≤5% Romanian WER.

### Why per-specialty lists are not derived from the nomenclators

The obvious move — seed 70 lists from `tier1.icd10_codes` (12,573 rows) and
`tier1.medicines` (32,042 rows) — was investigated and **rejected on evidence**.
Keyterms bias on the exact surface form, and neither nomenclator stores the
spoken form:

| Source | Stored as | Physicians say |
|---|---|---|
| `icd10_codes.label_ro` | `Insuficienta nereumatismala (valva) tricuspida` | *insuficiență tricuspidiană* |
| `medicines.dci` | `ATORVASTATINUM`, `AMIODARONUM` | *atorvastatină*, *amiodaronă* |

ICD-10 is stored **without diacritics**, so seeding from it would bias Scribe
toward stripping diacritics out of clinical records — paying $0.05/h to make
transcripts worse. It is also nomenclature phrasing (parentheses, "alte …"):
145 of the 470 circulatory codes are `alte`/`nespecificat` noise and 120 exceed
the 50-character keyterm cap. `medicines.dci` is Latin nominative per ANMDMR
convention; **zero of six** curated drug names match it verbatim.

Neither is a data defect — both are correct *as nomenclatures*. They are simply
not transcription vocabulary. Normalizing them (restoring diacritics, Latin →
Romanian morphology) is itself editorial guesswork, the line
`scripts/seed-specialty-hints.mjs` already draws: *"THIS IS EDITORIAL OPINION,
NOT DATA."*

What makes the cardiology list valuable is precisely what cannot be derived:
hand-curated **spoken** vocabulary, including phrases no nomenclator holds —
`de două ori pe zi`, `milimetri coloană de mercur`, `bătăi pe minut`.

### The model: neutral core + demand-driven curation, benchmark-gated

- `CORE_KEYTERMS_RO` (~37 terms) is specialty-neutral — vital signs, common lab
  analytes, dosing and administration. Every specialty measures blood pressure
  and writes "de două ori pe zi", so it carries no biasing risk anywhere.
  `keytermsForSpecialty()` composes core + specialty list and dedupes.
- **Curate a specialty when a practice of that specialty onboards**, not
  speculatively. One to three pilot clinics means at most three lists, never 70.
- **`BENCHMARK_CLEARED` gates everything.** Nothing reaches Scribe unless its
  specialty is listed there, and a key is added only in the same change that
  records numbers in `docs/decisions/stt-benchmark.md`. Curated-but-unmeasured
  is not good enough when the output becomes a clinical record.

`cardiologie` / `cardiologie_pediatrica` are **grandfathered** into
`BENCHMARK_CLEARED`: hand-curated against the real pilot practice, shipped
before the gate existed, benchmark still open (§7). To fail closed instead,
delete those two entries — cardiology then sends nothing until the numbers
exist. That is a one-line decision, deliberately left visible.

**Caveat on the lookup key.** `practices.specialty` is a free `varchar(100)`
with **no FK** to `tier1.specialty`, and it has already drifted: of 2,159
practices in dev, 171 are `general` and 1 is `diabet_si_nutritie` — neither is
a catalogue code (the catalogue's is `diabet`). Cardiology happens to match
exactly, so the registry works today, but a future specialty entry could
silently never match. Reconciling that column against the catalogue is its own
piece of work.

## 4. Subscription tier

**Decision: Creator ($22/mo) — done 2026-08-19. Move to Pro ($99/mo) once
scribe crosses ~100 h/month. Usage-based overage billing must be on.**

Starter (the prior plan) included **4.5 h/month** of Scribe v2. One physician at
20 consultations/day × 15 min is **~5 h/day**, ~110 h/month — the allowance was
exhausted before lunch on day one of a single pilot.

Creator includes **100 h Scribe v2**, 440k Flash / 220k multilingual characters,
and 5–10 concurrent requests. Note what the sizing table below implies: at
300–660 h of projected pilot scribe volume, **Creator's included hours cover at
most a third of it**. That is fine — overage bills at the same $0.22/h — but
only if usage-based billing is enabled. Without it the account hard-stops at
100 h, `requestChunkTranscription` starts throwing, and visits fall silently
into the manual-note path via the 30-minute `TRANSCRIPT_TIMEOUT`. **Confirm this
switch before the first pilot clinic**; it is the single highest-consequence
setting on the account.

Creator is the right home for 1–3 pilot clinics. Pro's value is as much its
20 concurrent requests as its 450 h — see the fan-out question in §7.

Pilot sizing (3 clinics × ~1.5 physicians, ~60% scribe adoption):

| Line item | Volume/month | Rate | Cost |
|---|---|---|---|
| Scribe v2 batch (visit scribe) | 300–660 h | $0.22/h | $66–145 |
| Keyterm prompting | same hours | $0.05/h | $15–33 |
| Scribe v2 Realtime (reception) | ~33 h | $0.39/h | ~$13 |
| TTS Flash v2.5 (reception) | ~530k chars | $0.05/1k | ~$26 |
| TTS multilingual v2 (assistant) | ~50k chars | $0.10/1k | ~$5 |
| **Total** | | | **~$125–220/mo** |

Two conclusions:

- **Unit economics hold.** ~$0.055 per 15-minute visit sits inside the
  $0.04–0.12/visit transcription budget in `docs/technical-architecture-en.md`.
  Against €349/mo Professional pricing this is well under 1% of ARPU.
- **The Flash switch pays for itself** — roughly half the reception TTS line,
  scaling linearly toward the 15-clinic target.

The binding constraint is plan *allowance and concurrency*, not unit cost.
Overage billing is what prevents a hard stop mid-consultation.

## 5. Retention and GDPR posture

Patient consultation audio is Art. 9 special-category data. ElevenLabs gates
**Zero Retention Mode** and **EU data residency** (`https://api.eu.residency.elevenlabs.io`)
behind Enterprise.

| Option | Substance | Cost | Residual risk |
|---|---|---|---|
| **A. Enterprise** | ZRM contractual, EU residency, DPA/SLA, BAA. Makes `ELEVENLABS_ZRM_CONFIRMED=1` truthful. | Custom, ≫ pilot budget | Lowest. Loses request history, so vendor-side troubleshooting gets harder. |
| **B. Self-serve + `enable_logging=false` + DPA** ⭐ | Same technical control ZRM uses, available on all plans, plus the standard DPA and per-practice patient consent. | $22–99/mo | Technical suppression without the contractual guarantee; data still resides in the US. |
| **C. PHI never reaches ElevenLabs** | Self-hosted Whisper for scribe; ElevenLabs for non-PHI TTS only. | Infra + ops | Lowest legal risk, highest build cost, forfeits Scribe v2's ≤5% RO WER. |

**Decision: B for the pilot, A as an explicit pre-GA gate.**

Rationale: `enable_logging=false` is a real control, not theatre — it is the
same parameter ZRM itself uses. Pilot volume is small and consent is obtainable
per practice. And the codebase already has the right seam to upgrade: the
`zrmConfirmed()` attestation in `src/lib/messaging/zrm.ts` flips the whole
posture from one env var.

### What B obliges us to be honest about

`ELEVENLABS_ZRM_CONFIRMED=1` on a non-Enterprise account asserts something
contractually false. Under option B the attestation means "logging is
suppressed per-request and a DPA is signed" — **not** "ZRM is contractually
enabled". `.env.example` now states both halves explicitly. Do not set it to
`1` until the DPA is signed.

### Exit criteria for A (pre-GA)

- More than ~5 clinics, or any clinic processing >500 consultation-hours/month; or
- a customer contract requiring EU data residency; or
- counsel's DPIA concluding the Art. 9 transfer needs contractual zero retention.

### Open commercial items

- [ ] Sign the ElevenLabs DPA.
- [ ] Update `docs/compliance/dpa-register.md` — **stale**: line 15 still names
      Deepgram as the STT vendor, line 17 lists ElevenLabs as TTS-only. Both
      wrong since 2026-07-27.
- [x] Move off Starter before the first pilot clinic — Creator, 2026-08-19.
- [ ] Confirm usage-based overage billing is enabled (§4).
- [ ] Contact ElevenLabs sales for indicative Enterprise pricing, so the
      pre-GA gate has a number attached rather than an unknown.

## 6. Usage metering (implemented)

Before this change no ElevenLabs minute or character was recorded anywhere —
`tier1.ai_usage` counts Claude tokens only. With no per-practice cap and no
record, overage exposure was unbounded by construction.

`tier1.voice_usage` (migration 0074) now records one row per billable
operation: `kind` (`stt_batch` / `tts`), model, `audio_seconds`, `characters`.
Writes are best-effort — an accounting failure must never fail a clinical
operation — matching the `ai_usage` discipline in `src/lib/ai/client.ts`.

**Known gap: reception realtime STT is not metered.** Those seconds are
consumed inside `services/voice-relay`, a plain Node process with no database
access by design. `tier1.reception_session` has `started_at`/`ended_at`, so the
minutes are derivable at session close; wiring that is deferred. Reception STT
is the smallest of the four cost lines (~$13/mo at pilot volume), so the
exposure from this gap is bounded and small.

## 7. Still open

- **The accuracy benchmark has never been run.** `scripts/stt-benchmark.ts` is
  built, but `docs/decisions/stt-benchmark.md` is still the pre-migration
  Deepgram document — status "⏳ awaiting benchmark run", sign-off unchecked,
  its only data point a synthetic macOS-TTS sample against `nova-3`. Its own
  gate is **WER ≤15% + medical-term recall ≥90%**. Run it against `scribe_v2`
  with and without keyterms on real Romanian consultation audio, and record the
  numbers. Until then the ≤5% RO WER figure is a vendor claim we have not
  independently reproduced.
- **The batch fan-out is untested at real concurrency.** `dispatch.ts` fires one
  request per 60-second chunk via `Promise.all` — ~30 concurrent for a 30-minute
  visit — with a comment asserting "provider-side concurrency already caps" it.
  The async endpoint most likely returns a task ID immediately and queues
  server-side, in which case the plan's concurrency ceiling never binds. But if
  it does bind, chunks fail, and the 30-minute `TRANSCRIPT_TIMEOUT` swallows the
  visit into the manual-note path. Record a >20-minute visit in staging and
  check for 429s before the first pilot; add a limiter only if the test shows one.
