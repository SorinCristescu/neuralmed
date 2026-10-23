# Demo Script — The Magic Moment

> **Purpose.** The pilot-pitch walkthrough a founder runs live for a prospective
> owner-physician. It stages the one moment that sells NeuralMed: *a recorded
> consultation becomes a review-ready clinical note in the doctor's own format,
> confirmed by keyboard in about ninety seconds — documentation turned from a
> writing task into a review task.*
>
> Everything here maps to shipped Phase-2 behaviour. The automated proof of the
> same data path is `tests/isolation/magic-moment.test.ts` (CI-green, fixture
> STT). This script is the **human** proof — run it with real audio.

---

## The one sentence

> "The note draft is ready two minutes after the consultation. You confirm it.
> You sign it."

Say it once at the start, and let the demo earn it. Do **not** oversell the AI —
the pitch is *documentation becomes review*, never *the machine decides*.

---

## Before the room (founder prep, do NOT do this live)

Lead time matters — the two-minute pipeline only feels magic if the setup is
already invisible.

- [ ] A practice account exists, signed in as an **owner-physician**.
- [ ] The **cardiology starter forms** are installed and active:
  - *Notă consultație cardiologie* (the clinical-note schema the draft renders into)
  - *Follow-up cardiologie* and the three consents (*contact*, *GDPR health-data*,
    *audio-recording*) — shows the practice is compliant by architecture.
- [ ] One **patient** on file (e.g. *Ion Popescu*) with the audio-recording
      consent captured — the recorder refuses without it.
- [ ] A **real audio clip** of a cardiology consultation in Romanian, ~60–90s,
      ending in a clear plan (diagnosis + two medications). The stub transcript in
      `src/lib/stt/dispatch.ts` is the shape to match if you record a fresh one.
- [ ] `DEEPGRAM_API_KEY` + `APP_URL` set so STT is **real** (not the stub) — this
      is the live-audio run the roadmap asks you to document.
- [ ] Phone/laptop mic tested once; dev stack (Next :3000, Inngest :8288) up.
- [ ] A watch. The ~2-minute claim is the demo — do not fake it, time it.

---

## Act 1 — "This is her note, not ours" (30 seconds)

**Goal:** establish that the AI fills *the practice's own schema*, so the draft
is recognisable before a single word is reviewed.

1. Open **Formulare** → *Notă consultație cardiologie*. Scroll the fields:
   *Motivul prezentării, Diagnostic, Tratament, …* — her headings, her order.
2. Line: *"Extraction doesn't invent a format. It fills this one. If you change a
   heading, the draft changes with it — that's the form builder, not a prompt."*

Leave the schema on screen a beat. The recognisability is the hook.

---

## Act 2 — The consultation (60–90 seconds)

**Goal:** capture, hands-free, and show that nothing is lost if the room is messy.

1. Open the patient → **Începe consultația** (Start visit).
2. Record the clip (or play the prepared audio into the mic). Talk over it:
   *"She's not typing. She's with the patient. The phone is just listening."*
3. Optional, if you want to show resilience: lock the phone / switch tabs
   mid-recording, come back. The banner shows the upload ledger — *"the server
   counts the chunks, so a dropped tab or a second device can't lose audio."*
4. **Termină consultația** (Finish). Note the guard: *"It won't end while a chunk
   is still uploading — no silent audio loss."*

The visit flips to **processing**. Start the watch.

---

## Act 3 — The two-minute wait (the honest part)

**Goal:** don't paper over the wait — frame it.

1. Go to the **dashboard**. The visit sits in the review queue as *processing*.
2. Line: *"This is the only wait in the whole product, and it happens while she's
   with the next patient — not while she's waiting on the screen. Transcription,
   redaction of anything identifying, then extraction into her schema."*
3. When the draft lands (target < 2 min), the queue shows it **oldest-first**
   with the patient name and how long it's been waiting. Stop the watch, say the
   number out loud. If it's 1:40, say 1:40 — the honesty is worth more than the
   round number.

> If STT is mid-outage or the audio is unusable, the visit surfaces a plain-text
> banner and a **"Documentează manual"** link, not an error. That's the fallback
> in Act 5 — you can pivot to it without losing the room.

---

## Act 4 — Review by keyboard (the ninety seconds that sell it)

**Goal:** confirmation is visibly *faster than writing*. Keyboard-first, per-field,
edits inline. This is the moment.

Open the draft. Two panes: the redacted transcript on one side (evidence
highlighted), the fields on the other.

1. **Confirm a field.** *Motivul prezentării* is pre-filled from what she said.
   One key — confirmed. *"She's not writing 'palpitations and fatigue.' She's
   agreeing with it."*
2. **The safety fields are different — on purpose.**
   - **Medications, one line at a time (FR-012).** Metoprolol 50 mg — confirm.
     Apixaban 5 mg — confirm. A third suggested drug she didn't actually
     prescribe — **reject** that line. *"No bulk 'accept all' on drugs. Every
     line is a separate decision, because a dose is a decision."*
   - **Diagnosis via the codebook (FR-013).** The *Diagnostic* field waits on an
     **ICD-10 autocomplete**. Type "fibrila…", pick *fibrilație atrială*. *"A
     diagnosis only enters the record as a real nomenclature code — never as free
     text the biller has to guess at later."*
3. **Confirmă nota** (Confirm note). One keystroke. Done.

Line to land it: *"That was about ninety seconds. Writing that note by hand is
five to eight minutes, forty times a day."*

---

## Act 5 — What she just signed (30 seconds)

**Goal:** the record is trustworthy — immutable, attributed, auditable, billable.

1. The visit is now **confirmed**. Show the note:
   - It is **immutable** — the confirmed note can't be silently edited; a
     correction is an **amendment** that appends and supersedes, leaving the
     original intact. *"This is a signed clinical record under Law 95/2006, not a
     draft you can quietly rewrite."*
   - The rejected drug line is **absent**; only the two confirmed medications
     became prescriptions.
   - The diagnosis is the **ICD-10 code**, ready for CNAS/SIUI reporting.
   - Every access left an **audit-log** row — who read, who confirmed, when.
2. **The manual fallback (optional but reassuring).** Append `?manual=1` to any
   visit, or use the "Documentează manual" link. She fills the *same* schema by
   hand — even offline: *"On a bad-signal day she still documents in her own
   format. It saves on her device and syncs the moment she's back online. The AI
   is the fast path, never the only path."*

---

## The close

> "You never left the format you already use. You never typed the note. You
> confirmed it, and you signed it — and it's a compliant record the second you
> do. That's the whole product: **documentation stopped being writing and became
> review.** The evenings you get back are the part your colleagues will hear
> about."

---

## If something breaks (founder's safety net)

| Symptom | Say this, do this |
|---|---|
| Draft slower than ~2 min | *"This runs while she's with the next patient."* Keep talking Act 1's schema value; the watch is honest, the wait is real. |
| STT unusable / outage | Pivot to **Act 5's manual fallback** (`?manual=1`) — same schema, no AI. The fallback *is* a feature, not a failure. |
| ICD-10 autocomplete empty | The nomenclature is a per-practice import; confirm it's loaded in prep. Free text is intentionally **not** accepted (FR-013). |
| Mic/consent refuses recording | Recording requires the **audio-recording consent** on the patient — capture it in prep, not live. |

---

## What is proven where

- **Automated, CI-green (fixture STT):** `tests/isolation/magic-moment.test.ts`
  drives transcript → keyboard review (field confirm, per-line med confirm,
  ICD-10 commit) → confirm, and asserts the immutable note, per-line
  prescriptions, the committed code, the FR-014 edit distance, and the audit
  trail — through the real server functions.
- **Manual, real audio (this script):** the founder's live run with Deepgram
  STT. Record the wall-clock draft time and any transcription misses per pilot;
  that number is the launch-readiness signal from the product-vision's blocking
  dependency (Romanian medical STT quality).
- **Browser click-through (deferred):** the Playwright walkthrough that clicks
  this exact flow through the UI is pending Clerk test-instance credentials + CI
  secrets — the same authed-click-through item deferred on TASK-030/034. Until
  then this script is the human walkthrough and the isolation test is the gate.

---

## The demo cabinet's scenarios (demo.neuralmed.io)

Every demo cabinet is seeded with the patient ↔ appointment scenarios below
(`src/lib/demo/blueprint/scenarios.ts`, #19). Switch persona in **Configurator
demo**. Dates move with "today", so look for names, not days.

| Scenario | Persona | Where it shows |
|---|---|---|
| A family on one phone | Dr. Ioana Marin or Maria Ilie | **Pacienți** → search "Zaharia": Raluca, Tudor and Ilinca share one number. On Tudor's and Ilinca's **Fișă**, the Aparținător panel names Raluca (mamă). **Programări**, next working morning: three appointments in a row, one on each Fișă. |
| No phone | any | **Pacienți** → Vasile Ardelean: the **Fișă** warns he gets no reminders, form links or messages. His appointment is with Dr. Ioana Marin in the next days. |
| A foreign number | any | **Pacienți** → Andrei Munteanu: a +44 number, stored and shown as entered. Appointment with Dr. Andrei Pop, booked from the portal. |
| An open Posibil duplicat | any; merging needs a Medic | **Pacienți** → **Posibile duplicate**: "Maria Popescu" (full record) and "Popescu Maria" (booked by the Recepția AI, no CNP yet). Each **Fișă** links to the other; as Dr. Andrei Pop it also offers **Unește fișele**. |
| A rejected pair (twins) | any | Iulian and Iuliana Lungu, same phone and birth date: flagged by the system, rejected by Maria Ilie, so they do **not** appear under Posibile duplicate. |
| «Pacient sosit» | Dr. Ioana Marin or Laura Stan | **Azi** and **Programări**, today: Irina Cozma, channel «Venit direct», confirmed. The contact and recording consents are signed on the tablet; the badge shows the forms still to do (**În așteptare**). |
| Identity proposals (Recepție may accept) | Maria Ilie | **Fișă** of Elisabeta Matei (new address, from the pre-visit form) and Simona Rădulescu (ID card, insurance). |
| A new number from the Recepția AI | Maria Ilie | **Fișă** of Constantin Avram: «de la Recepția AI, numărul de pe care a sunat». |
| A clinical proposal (Medic only) | Dr. Ioana Marin | **Fișă** of Larisa Oprea → **Fișa medicală**, «Propuneri de modificare»: an Antecedent (a surgery) sent by the patient. Maria Ilie does not see it. |
| Administrator fără rol clinic | Laura Stan | **Programări** opens and books; **Pacienți** shows identity only, no Date clinice; **Organizație** is open. |
