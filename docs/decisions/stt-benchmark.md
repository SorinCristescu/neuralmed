# Decision: STT vendor for Romanian medical audio (TASK-029)

**Status:** ⏳ awaiting benchmark run — needs `DEEPGRAM_API_KEY` + a consented audio sample
**Question:** PRD § Open Questions Q1 — is Deepgram good enough on Romanian medical speech?
**Options:** proceed with Deepgram / add custom vocabulary / trial alternates (Speechmatics, self-hosted Whisper large-v3) on the same sample.

## How to run the benchmark

1. Add `DEEPGRAM_API_KEY` to `.env.local` (create a **EU-processing, zero-retention** project in the Deepgram console first — that setting is a GDPR requirement, not a nicety).
2. Prepare the sample:
   - **Audio** — a consented real consultation recording, or a realistic scripted stand-in: two people reading a ~5-minute cardiology consultation script aloud (phone-quality mic, some room noise — match pilot conditions).
   - **Reference** — a hand-corrected, word-accurate transcript of that audio in a plain `.txt` file, with diacritics.
3. Run:

   ```bash
   npx tsx --env-file=.env.local scripts/stt-benchmark.ts <audio-file> <reference.txt> --label "sample 1"
   ```

   The script tries the models given by `--models` (default `scribe_v2,scribe_v1`, both `language_code: ro`), each with and without the 216-term cardiology keyterm list (`src/lib/stt/keyterms-ro.ts` — the same list the live pipeline sends), and appends a metrics block below. If a model rejects Romanian or the vocab parameter, that error is recorded as a finding.

   Known caveat: Deepgram's keyterm prompting (nova-3) has historically been **English-only**, so the "nova-3 + vocab" arm may come back as an API error. If it does, the vocabulary signal comes from the nova-2 `keywords` arm — and "vocab impact is only measurable on nova-2" is itself an input to the verdict.

**PHI note:** only metrics land in this file. Raw transcripts go to `.stt-benchmark/` which is gitignored — never commit them.

## What the numbers mean

- **WER** — word error rate vs the hand-corrected reference (lower is better). Rule of thumb for scribe viability: **≤ ~15%** on realistic audio is workable because the extraction step (Sonnet) is robust to transcription noise on non-critical words; **> 25%** means medication names and dosages get mangled and the per-field review burden defeats the magic moment.
- **WER (diacritic-folded)** — same, ignoring diacritics; isolates "wrong word" errors from "right word, missing ș/ț/ă" errors, which are harmless to extraction.
- **Medical terms hit** — of the vocabulary terms that occur in the reference, how many the hypothesis got. This is the number that matters most: dosages and drug names are safety-typed fields.

## Decision criteria

| Verdict | Condition | Consequence |
|---|---|---|
| ✅ Proceed | best config WER ≤ 15% AND medical-term recall ≥ 90% | Lock the winning model + vocab config into TASK-035 |
| ⚠️ Proceed with vocab | vocab config clears the bar, bare config doesn't | Custom vocabulary becomes mandatory in TASK-035 |
| ❌ Trial alternates | no config clears the bar | Benchmark Speechmatics / self-hosted Whisper large-v3 on the same sample before building TASK-035 |

## Founder sign-off

- [ ] Benchmark run on a realistic sample (results below)
- [ ] Verdict recorded: __________
- [ ] Winning config (model + vocab on/off): __________

---

<!-- benchmark runs are appended below by scripts/stt-benchmark.ts -->

## Preliminary signal (2026-07-07, not a benchmark run)

While wiring TASK-035, a synthetic sample (macOS TTS voice "Ioana" reading a
scripted cardiology sentence with vitals) was sent to the live API with the
founder's key — `nova-3`, `language: ro`, `smart_format`:

> in: „...palpitații și oboseală la efort. Tensiune arterială o sută cincizeci cu nouăzeci și cinci."
> out: „Pacientul se prezintă pentru palpitații și oboseală la efort, tensiunea arterială 150 cu 95."

Verbatim transcription including number normalization ("o sută cincizeci" →
"150"). Synthetic TTS audio is far cleaner than consultation-room speech, so
this does NOT satisfy the benchmark — but it derisks the plumbing (key,
model, `ro` support) and is an encouraging baseline. The real run still
needs the founder's consented/scripted sample.
