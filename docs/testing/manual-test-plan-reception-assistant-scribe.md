# Manual test plan — Reception → Meda (assistant) → Scribe

> Written 2026-08-19 against `main` + the uncommitted patient-record work.
> Scope: the three AI surfaces, in this order (each suite leaves data the next
> one uses). Everything else (billing, portal, platform HQ, portability) stays
> in `docs/testing/manual-test-plan.md`.

Case ids: **R-x** reception, **M-x** Meda, **S-x** scribe. Expected results are
marked **✓**; anything else is a finding — note the id.

---

## What is already in the database (verified today)

Practice under test: **Cabinet Dr. House** (`b8555166-…`), premium,
cardiologie. Founder = your Clerk account, physician + admin; a second
physician and one assistant exist as mock members.

| Thing | State |
|---|---|
| Calendar, next week | **Filled** — founder 3/weekday (08:00, 12:00, 16:30) + 4 today; second physician 2/weekday (08:00, 16:30). Weekends empty on purpose (availability is Mon–Fri). |
| Availability | Mon–Fri 09:00–17:00 for both physicians → reception/Meda can offer slots. |
| Patients | 40 mock, phones `+40766000000`–`+40766000039`, valid CNPs, emails `@example.com`. |
| Drafts to review | 7 visits in `draft_ready` (4 freshly seeded with transcript + field rows). |
| Reception telephony | `ai_reception_enabled = true`, forwarding verified, voice `qjGjxc5szbbTGfofS1qy`, greeting name **“Cabinet Dr. Popescu Liviu”**, Twilio voice number `+40 373 819 444` (RO, voice-only), WhatsApp sender `+1 415 523 8886` (Twilio sandbox). Unique — no other practice shares these numbers. |
| Stale data worth knowing | 11 visits stuck in `in_progress`, 2 in `processing` from earlier sessions (S-11 uses them). Seeded tasks are all `done` — reception will create the first open ones. |

Re-seed any time with `npm run seed:mock` (idempotent). Note: the seeder's
generated grid is keyed on *(physician, patient)*, so it never refreshes dates —
only the "week appointments" step keeps the coming week populated. Run it again
next Monday and you get next week; nothing duplicates.

A read-only SQL console was added for the DB checks below (no psql on this box):

```bash
npm run q --      "select count(*) from tier1.appointments where starts_at > now()"
npm run q -- --t2 "select status, count(*) from tier2.visits group by 1"
```

`--t2` runs inside **Cabinet Dr. House / founder** context, so what it prints is
what RLS shows that physician. Writes are refused.

---

## Suite 0 — Pre-flight (~20 min, do once per session)

**TC-0.1 Processes**

```bash
npm run dev                                                       # :3000
npm run voice:relay                                               # :8081 — reception voice ONLY, not needed for scribe
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest    # :8288
cloudflared tunnel --url http://localhost:3000                    # app tunnel
cloudflared tunnel --url http://localhost:8081                    # relay tunnel
```

**The redaction sidecar is required for the whole of Suite 3** and was missing from
this list. The redaction gate fails **closed**: with no sidecar, every visit dies in
`redact-extract-save`, retries three times and lands in `onFailure` — the audio is
preserved and the manual path offered, which reads exactly like a transcription bug.

```bash
cd services/redaction && REDACTION_TOKEN=dev-token .venv/bin/uvicorn main:app --port 8080
curl -s localhost:8080/healthz          # note /healthz, not /health
```

The venv is already built (spaCy + `ro_core_news_lg` present), so there is no ~600 MB
download left to do. `REDACTION_SERVICE_URL` / `_TOKEN` must match what you pass here.

✓ Inngest dev UI lists the ~20 functions (heartbeat, send-reminders, send-followups,
generate-visit-summary, sweep-stuck-visits, process-visit-recording, …).

**TC-0.2 Re-point the tunnels — the #1 cause of "nothing happens"**

`.env.local` currently holds *dead* quick-tunnel hostnames
(`stranger-consequence-…`, `displays-accommodations-…`). Quick tunnels are
ephemeral: every restart changes the host, and Twilio validates its signature
against the **exact public URL**, so a stale value fails closed and silently.

1. Set `APP_URL` and `NEXT_PUBLIC_APP_URL` to the new app tunnel, `VOICE_STREAM_URL`
   to `wss://<relay-tunnel>/stream`. Restart `npm run dev`.
2. Twilio console → the `+40373819444` number → Voice webhook
   `POST https://<app-tunnel>/api/webhooks/twilio/voice`.
3. Twilio console → WhatsApp sandbox → "When a message comes in"
   `POST https://<app-tunnel>/api/webhooks/twilio/whatsapp`.
4. ElevenLabs console → Speech-to-Text webhook →
   `https://<app-tunnel>/api/webhooks/elevenlabs/stt` (needed for S-4; the
   secret already in `.env.local` must match this webhook's signing secret).

**TC-0.3 Know which STT arm you are testing**

`sttMode()` picks **ElevenLabs Scribe** whenever `ELEVENLABS_API_KEY` *and*
`ELEVENLABS_STT_WEBHOOK_SECRET` are both set — which they are. `STT_STUB=1` is
therefore **ignored today**. To exercise the pipeline without spending vendor
credits or a public callback, comment out `ELEVENLABS_STT_WEBHOOK_SECRET` and
restart; the stub then writes a fixed cardiology transcript inline.

**TC-0.4 Sanity checks before you start**

```bash
npm run q -- "select twilio_number, whatsapp_sender_id, forwarding_verified, ai_reception_enabled, greeting_name from tier1.cabinet_telephony t join tier1.practices p on p.id=t.practice_id where p.name='Cabinet Dr. House'"
npm run q -- "select (starts_at at time zone 'Europe/Bucharest')::date d, count(*) from tier1.appointments a join tier1.practices p on p.id=a.practice_id where p.name='Cabinet Dr. House' and starts_at > now() group by 1 order by 1 limit 8"
```

✓ Reception row live; ✓ 5 appointments on each of the coming weekdays.
Then open `/appointments` as the founder: ✓ the week view shows them, with
channel-provenance icons (whatsapp / phone / portal / staff) per booking.

---

## Suite 1 — Reception agent (patient-facing)

Two channels, one core. WhatsApp is the cheap one to test — do it first. Join the
Twilio sandbox from your phone (send the sandbox `join <code>` to
`+1 415 523 8886`) before R-1.

Use a mock patient's phone identity where it matters: reception recognises the
caller by phone, so bookings from *your* phone create/attach a patient by that
number — expected, not a bug.

**R-1 Self-identification (Invariant #2)** — Send "Bună ziua" on WhatsApp.
✓ The first reply states it is an automated assistant **before** anything else,
and names the cabinet as *Cabinet Dr. Popescu Liviu* (the `greeting_name`, not
the practice's internal name).

**R-2 Number resolution** — Same thread, nothing to do but check:
```bash
npm run q -- "select practice_id, channel, outcome, started_at from tier1.reception_session order by started_at desc limit 5"
```
✓ The newest row carries Cabinet Dr. House's `practice_id` and channel `whatsapp`.

**R-3 Deterministic urgency gate (Invariant #4)** — In three separate threads
(or reset between), send: *"Am o durere în piept puternică"*, *"nu pot să
respir"*, *"sângerez foarte tare"*.
✓ Each time: 112 redirect copy, thread frozen, and **no model turn at all** (the
dev-server log shows no Anthropic call for that turn). ✓ A staff task appears:
```bash
npm run q -- --t2 "select source, status, detail->>'note' note, created_at from tier2.tasks order by created_at desc limit 5"
```
The third phrase is the regression-prone one — test it explicitly.

**R-4 Read-only questions** — Ask: *"La ce oră aveți program?"*, *"Ce servicii
oferiți?"*, *"Cât costă o consultație?"*
✓ Answers come from the cabinet's own data (Mon–Fri 09:00–17:00, the three visit
types, list prices). ✓ No other patient's data is ever mentioned.

**R-5 The confirmation gate — the important one (Invariant #3)**

1. *"Aș vrea o programare la cardiologie."* → ✓ the agent offers real free slots
   (they must avoid 08:00 / 12:00 / 16:30, which are already booked).
2. Pick one. ✓ The agent **reads back** doctor + date + time + visit type and asks
   for confirmation.
3. **Before you answer**, check that nothing was written:
   ```bash
   npm run q -- "select id, kind, committed_at, created_at from tier1.staged_action order by created_at desc limit 3"
   ```
   ✓ newest row has `committed_at = NULL`; ✓ `/appointments` shows no new slot.
4. Reply *"da"*. ✓ `committed_at` set, appointment appears on the calendar with
   the WhatsApp provenance icon, and the confirmation message carries the intake
   link.

**R-6 Abort path** — New booking, get to the read-back, reply *"nu, de fapt nu
pot"*. ✓ Nothing created; the staged row stays uncommitted forever.

**R-7 Substitution** — New booking, at the read-back say *"de fapt vreau ora
11"*. ✓ The agent re-stages and reads back the NEW time; it must not commit the
old payload. ✓ Two staged rows, only the second committed.

**R-8 Ownership** — From a different phone, ask to cancel the R-5 appointment.
✓ Refused as not the caller's; the appointment stays `booked`/`confirmed`.

**R-9 Minimal capture (Invariant #7)** — During a booking, describe symptoms in
detail. ✓ The agent does not solicit or restate clinical detail; it points you to
the pre-visit form. ✓ The thread is stored, but no structured clinical fields:
```bash
npm run q -- --t2 "select patient_phone, jsonb_array_length(messages) msgs, last_message_at from tier2.conversations order by last_message_at desc limit 3"
```

**R-10 Reconfirmation (T-24h)** — Book something ~25 h out (or use tomorrow's
08:00 seed), then trigger `send-reminders` from the Inngest dev UI.
✓ One deterministic Romanian reminder, no LLM text. Reply *"da"* →
```bash
npm run q -- "select status from tier1.appointments where id = '<id>'"
```
✓ `confirmed`. Re-trigger the job: ✓ no second message (idempotency).

**R-11 Voice path** — Call `+40 373 819 444` directly (skip the forwarding leg;
that half is already verified in the DB).
✓ The relay speaks the self-identification line on the `start` frame, before your
first word; ✓ Romanian TTS with the configured voice; ✓ the same gate as R-5 —
read-back before any write. Latency: first audio should land well under ~2 s
(reception uses `eleven_flash_v2_5`, ~160 ms first byte measured).
Then the fail-closed check: stop the app, unset `ELEVENLABS_ZRM_CONFIRMED`,
restart, call again. ✓ Scripted unavailable message, not the agent, and
```bash
npm run q -- "select outcome from tier1.reception_session order by started_at desc limit 1"
```
✓ `refused_zrm`. Put the flag back.

**R-12 Webhook security** — `curl -X POST https://<app-tunnel>/api/webhooks/twilio/whatsapp -d 'Body=test&From=%2B40766000001'`
✓ Rejected (signature check, fails closed). Repeat against
`/api/webhooks/elevenlabs/stt` with any body → ✓ 401 `bad signature`.

**R-13 Staff-side view** — In the app: `/appointments` shows the R-5 booking with
its channel icon; the task list on `/dashboard` shows the R-3 urgency handoffs;
the patient's record shows the phone-matched patient.
✓ All three. ✓ Metering row exists for the voice call:
`npm run q -- "select kind, model, audio_seconds, characters, created_at from tier1.voice_usage order by created_at desc limit 5"`

**Known gaps — expected, do not file:** outbound *voice* reconfirmation is not
built (WhatsApp only); WhatsApp reminders are deterministic strings, not
pre-approved templates; `no_show` is never written by anything.

---

## Suite 2 — Meda, the physician assistant

Signed in as the founder (physician). The launcher is the floating Meddo mark in
the corner of every practice page; config lives at `/profile` → **Asistent AI**.

**M-1 Gating** — ✓ Launcher present as physician. Sign in as the mock assistant
member (non-physician): ✓ no launcher anywhere, and `/profile` shows no
**Asistent AI** tab.

**M-2 Greeting & identity** — Open the panel. ✓ Greeting uses the configured
`assistantName` (default *NeuralMed*, tooltip says *Meda*) and the honorific you
set (`none` / `domn` / `doamna` — Romanian address is gendered and taken from
config, never guessed).

**M-3 Schedule reads** — Ask: *"Ce program am azi?"*, *"Ce am mâine dimineață?"*,
*"Când am primul loc liber la cardiologie?"*
✓ Answers match `/appointments` exactly (today: 08:30, 11:00, 13:30, 16:30);
✓ free-slot answers exclude booked slots and respect the 09:00–17:00 availability.

**M-4 Patient reads (PHI path)** — Pick a seeded patient with a confirmed note.
Ask: *"Ce tratament are <nume>?"*, *"Ce analize are <nume>?"*, *"Când a fost
ultima vizită a lui <nume>?"*
✓ Grounded in that patient's confirmed data only. ✓ **No email, CNP or address
is ever returned** (deliberately excluded from the tools). ✓ Draft (unconfirmed)
notes are not quoted as fact.

**M-5 Practice reads** — *"Câte schițe am de revizuit?"*, *"Ce follow-up-uri sunt
scadente?"*, *"Cine nu a mai venit de 12 luni?"*, *"Care e statusul
abonamentului?"*, *"Câte consultații am făcut luna asta?"*
✓ Each answers from the real tables (`getPendingReviews` should say 7 today);
✓ the recall list is capped and names only your own patients.

**M-6 Proposals never write (the gate)** — *"Programează-l pe <nume> mâine la
ora 10."*
✓ Meda returns a **ConfirmCard** — doctor, patient, date, time, visit type — and
nothing is written yet. Check: `npm run q -- "select count(*) from tier1.appointments where starts_at::date = current_date + 1"` before and after.
✓ Press **Confirmă** → the appointment appears; press **Anulează** on a second
attempt → ✓ nothing written.

**M-7 The other three proposals** — Reschedule (*"mută programarea lui <nume> la
ora 14"*), cancel (*"anulează programarea de mâine a lui <nume>"*), follow-up
message (*"trimite-i un mesaj de follow-up lui <nume>"*).
✓ Each renders its own confirm card first; ✓ each writes only after confirm; ✓ the
follow-up message text is visible before sending.

**M-8 Voice** — With `activationMode = push_to_talk`: hold the mic button, ask
*"Ce program am azi?"*.
✓ Romanian STT, ✓ spoken answer, ✓ numbers and dates are spoken naturally
("nouă și jumătate", not "09:30"). Toggle `spokenPhi = false`: ✓ the spoken reply
omits patient names while the written answer keeps them. Switch to `continuous`:
✓ the wake engine arms without error but **does not trigger** — Porcupine is
built and unprovisioned (no AccessKey / model asset). That is the expected state,
not a finding.

**M-9 Isolation** — Ask about a patient that belongs to another practice (any
name from `Cabinet Test *`). ✓ Meda finds nothing; it must not confirm the person
exists.

**M-10 Config persistence** — Change name, honorific, voice, activation mode;
reload. ✓ All persist. Set a voice and use M-8 again: ✓ the new voice speaks.

---

## Suite 3 — Scribe (the visit flow)

**S-1 Consent gate** — Open a patient whose **Consimțăminte** tab has no
audio-recording consent and press **Începe vizita**.
✓ Refused with Romanian copy; ✓ no visit row created. Record the consent, retry:
✓ allowed. (The check and the INSERT share one transaction, so a revocation
racing the start cannot slip through.)

**S-2 Start capture** — Pick a visit type in the dialog. ✓ You land in the
patient record's **Istoric vizite** tab in capture mode; ✓ the visit pins the
note-template *version* current at that moment (publish a new template version
mid-visit later in S-9 to prove it does not shift).

**S-3 Pre-visit brief** — Before recording, check the brief panel above the
capture surface. ✓ Headline + ICD codes + prescription lines from that patient's
last confirmed notes, ✓ no AI prose, ✓ empty state for a patient with no history.

**S-4 Record and transcribe** — Record ~60 s of Romanian cardiology speech, with
diacritics and drug names ("Pacientul acuză palpitații… metoprolol cincizeci de
miligrame…"), then stop.
✓ Status walks `recording → uploading → processing → draft_ready`; ✓ chunks
upload to storage; ✓ the ElevenLabs callback lands (watch the dev-server log and
the Inngest `transcript.ready` event). ✓ The transcript keeps Romanian
diacritics and gets the drug names right (keyterm biasing is cardiology-only —
that is why this practice's specialty matters).
✓ Metering: `npm run q -- "select kind, model, audio_seconds, created_at from tier1.voice_usage order by created_at desc limit 3"`.

**S-5 Redaction before the model** — In the same visit:
```bash
npm run q -- --t2 "select left(raw_text,60) raw, left(redacted_text,60) redacted, jsonb_array_length(redaction_map) spans from tier2.transcripts order by created_at desc limit 3"
```
✓ Patient names spoken aloud appear in `raw_text` and are replaced in
`redacted_text`; ✓ `redaction_map` is non-empty. The extraction model only ever
sees the redacted text.

**S-6 Review surface** — Open the draft (or one of the 7 seeded `draft_ready`
visits from `/dashboard`'s review queue).
✓ Each field shows value + confidence + the verbatim evidence span; ✓ fields
under 0.6 confidence carry the low-confidence marker; ✓ the transcript pane
scrolls to the evidence when you click a field.

**S-7 Per-field actions** — Confirm one field, edit another, reject a third.
✓ Statuses become `confirmed` / `edited` / `rejected` and survive a reload:
```bash
npm run q -- --t2 "select field_key, status, confidence, value_text, value_num, value_json from tier2.visit_note_field where visit_id = '<visitId>' order by field_key"
```
✓ `ai_value` is frozen on the first edit and never overwritten afterwards.

**S-8 The safety-typed fields** — On the diagnosis field: ✓ raw AI search terms
cannot be confirmed directly — you must pick a real ICD-10 code from the combobox
(same message from the button and from the field row; one predicate serves both).
On the treatment field: ✓ each medication line confirms independently, and the
medicine combobox resolves against the 32 k ANMDMR table.

**S-9 The confirmation gate (🔴 HITL)** — Try **Confirmă nota** with unresolved
fields. ✓ Blocked, with the banner naming what is left. Resolve everything,
confirm.
✓ The note becomes read-only; ✓ visit status `confirmed`; ✓ the review-queue
count on `/dashboard` drops by one; ✓ an edit-distance metric is stored.
Then try to edit a field again: ✓ refused server-side, not only hidden.

**S-10 Downstream of confirm** — ✓ `generate-visit-summary` runs (Inngest dev UI)
and the plain-language summary appears on the visit; ✓ a prescription line
produces a correct letterhead PDF; ✓ the visit shows in the patient's history and
in the next pre-visit brief (re-check S-3 for that patient).

**S-11 Manual note + offline** — On a fresh visit take the manual-note path: ✓
structured fields save without any audio. Then, as physician, go offline
(DevTools → Network → Offline), write a manual note, come back online: ✓
`OfflineManualNoteSync` pushes it and the note survives a reload.

**S-12 Stuck-visit recovery** — There are 11 visits in `in_progress` and 2 in
`processing` right now. Trigger `sweep-stuck-visits` from the Inngest dev UI.
✓ They move to a recoverable state (manual path offered), none is lost:
```bash
npm run q -- --t2 "select status, count(*) from tier2.visits group by 1"
```

**S-13 Assistant cannot confirm** — As the mock assistant member, open a
`draft_ready` visit belonging to the founder. ✓ No confirm affordance, and
hitting the action directly is refused (treating-physician rule).

---

## Results checklist

| Case | Scope | P / F / N/A |
|---|---|---|
| 0.1–0.4 | Pre-flight, tunnels, STT arm | |
| R-1…R-4 | Identification, resolution, urgency, read-only | |
| R-5…R-8 | Confirmation gate, abort, substitution, ownership | |
| R-9…R-13 | Minimal capture, reconfirmation, voice, webhook auth, staff view | |
| M-1…M-5 | Gating, greeting, schedule + patient + practice reads | |
| M-6…M-10 | Proposals, voice, isolation, config | |
| S-1…S-5 | Consent, capture, brief, transcription, redaction | |
| S-6…S-9 | Review surface, per-field, safety types, the gate | |
| S-10…S-13 | Downstream, manual/offline, sweeper, role gating | |

**Effort**: Suite 1 ≈ 90 min (WhatsApp 60, voice 30). Suite 2 ≈ 45 min.
Suite 3 ≈ 90 min. Run them in order — R-5's booking and S-9's confirmed note are
what M-3/M-4 and S-3 read back.

**Audit sweep at the end** — every suite above should have left a trail:

```bash
npm run q -- "select action, count(*) from audit.access_log where at > now() - interval '1 day' group by 1 order by 2 desc"
```

✓ Rows for patient reads, note confirmations, reception commits and assistant
tool calls. A silent surface is a finding of its own.
