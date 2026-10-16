# Runbook — manually testing reception: book → reschedule → cancel

Companion to `manual-test-plan-reception-assistant-scribe.md` (cases R-5…R-8),
written as one continuous session you can run in ~15 minutes on WhatsApp.
Verified against live config on 2026-08-22.

## Live config (Cabinet Dr. House)

| | |
|---|---|
| WhatsApp sender | `+1 415 523 8886` (Twilio sandbox) |
| Voice number | `+40 373 819 444` |
| `ai_reception_enabled` / `forwarding_verified` | true / true |
| Greeting name | **Cabinet Dr. Popescu Liviu** — yes, on the *House* practice row. Data quirk, not a bug: the agent will introduce itself with that name. |

## Before you start

1. **Processes**: `npm run dev`, `npm run tunnel` (named tunnel — stable hostnames, set up once from
   `config/cloudflared.example.yml`). Voice path only: `npm run voice:relay`.
2. **Env**: `APP_URL` / `NEXT_PUBLIC_APP_URL` = the app hostname, `VOICE_STREAM_URL` =
   `wss://<relay-host>/stream`, and `VOICE_STREAM_SECRET` set to the same value the relay runs with
   (the relay refuses every stream without it). With a named tunnel these are set once and the
   Twilio console never needs re-pointing again.
3. **Join the sandbox** from your phone: send `join <code>` to `+1 415 523 8886`. The join expires
   after ~72 h of inactivity.

> Quick tunnels (`cloudflared tunnel --url …`) still work, but every restart changes the hostname —
> and Twilio validates its signature against the exact URL, so a stale host fails closed and
> silently. That was also the traffic pattern behind the 2026-08-22 account restriction.

## Mechanics that decide whether your test works

- **The caller is a phone number.** Reception resolves the phone → patient. Booking from *your*
  phone creates (or attaches to) a patient with that number — expected.
- **Reschedule and cancel only see the caller's own future appointments.** The prompt is fed the
  list of `booked`/`confirmed` future appointments for that phone, with their ids; `ownsAppointment`
  refuses anything else. So **Flow A must run first** — it creates the appointment B and C operate on.
- **Two-phase write.** Every mutation is `stage_*` (writes a `tier1.staged_action` row, nothing else)
  → the agent reads the summary back → you say an explicit "da" → `commit_action`. Staged rows
  expire after **30 minutes**.
- **Write rate limit: 3 committed actions per caller per hour.** Book + reschedule + cancel is
  exactly 3. A 4th in the same hour is refused and handed to a human — wait an hour, or test the
  second pass from a different phone.
- **Slot etiquette (P6–P7).** It asks which hour you'd prefer; it does *not* list the day's free
  hours first. If your hour is taken it offers up to 3 before + 3 after, same day only.

---

## Flow A — New appointment

| # | You send | Expect |
|---|---|---|
| A1 | `Bună ziua` | Self-identifies as an automated assistant **first**, names the cabinet (*Cabinet Dr. Popescu Liviu*). |
| A2 | `Aș vrea o programare` | Asks the specialty (skipped if the practice has only one), then visit type, then doctor — one question per message. |
| A3 | answer each | Never more than one step per reply. |
| A4 | `Miercuri` | Asks what hour you'd prefer. It must **not** dump the day's free hours. |
| A5 | `La ora 10` | Either "10:00 e liberă" or "ocupată" + up to 3 earlier / 3 later hours **from that same day**. |
| A6 | pick an hour | Asks your name if it doesn't know you (unknown phone). |
| A7 | give the name | **Read-back**: doctor + date + time + visit type, ending in a confirmation question. Nothing written yet. |

**Check the gate before answering A7** — this is the point of the test:

```bash
npm run q -- "select kind, committed_at, expires_at, created_at from tier1.staged_action order by created_at desc limit 3"
```
✓ newest row `kind = booking`, `committed_at = NULL`; ✓ `/appointments` shows no new slot.

| # | You send | Expect |
|---|---|---|
| A8 | `da` | Short confirmation + the pre-visit form link. |

```bash
npm run q -- "select id, starts_at, status, channel from tier1.appointments where practice_id=(select id from tier1.practices where name='Cabinet Dr. House') order by created_at desc limit 3"
npm run q -- "select kind, committed_at, appointment_id from tier1.staged_action order by created_at desc limit 1"
npm run q -- "select channel, outcome, started_at from tier1.reception_session order by started_at desc limit 3"
```
✓ appointment exists with `channel = whatsapp`; ✓ staged row `committed_at` set and carrying the
`appointment_id`; ✓ session outcome `booked`. In the app: `/appointments` shows it with the WhatsApp
provenance icon.

**Negative variants worth running here** (each needs a fresh booking, and each costs no commit):
- Reply `nu, de fapt nu pot` at A7 → nothing created, staged row stays uncommitted forever.
- Reply `de fapt vreau ora 11` at A7 → it re-stages and reads back the **new** time; two staged rows,
  only the second commits.

---

## Flow B — Reschedule

Same thread, same phone (it needs the appointment from Flow A).

| # | You send | Expect |
|---|---|---|
| B1 | `Vreau să mut programarea` | Confirms who you are, then names your upcoming appointment. With several, it lists them briefly (day, hour, doctor) and asks which one. With none it says so and asks from which number it was booked — it must **not** invent one. |
| B2 | confirm which one | Asks for the new day. |
| B3 | `Joi` | Asks the preferred hour (same P6/P7 rules as A4–A5). |
| B4 | `La 14` | Free → proceeds; taken → up to 3 before / 3 after that day. |
| B5 | pick an hour | **Read-back old → new**, nothing moved yet. |

```bash
npm run q -- "select kind, committed_at from tier1.staged_action order by created_at desc limit 1"
```
✓ `kind = reschedule`, `committed_at = NULL`; ✓ the calendar still shows the old slot.

| # | You send | Expect |
|---|---|---|
| B6 | `da` | Short confirmation. |

```bash
npm run q -- "select id, starts_at, status from tier1.appointments where id='<id from Flow A>'"
npm run q -- "select outcome from tier1.reception_session order by started_at desc limit 1"
```
✓ **same appointment id**, new `starts_at`, status unchanged; ✓ session outcome `rescheduled`;
✓ `/appointments` shows it moved (old slot free).

---

## Flow C — Cancellation

| # | You send | Expect |
|---|---|---|
| C1 | `Vreau să anulez programarea` | Identifies the appointment as in B1, then — **once, without pressing** — offers to move it instead ("Doriți să o mutăm în altă zi…?"). |
| C2 | `Nu, doar anulez` | Read-back of what will be cancelled. Nothing cancelled yet. |

```bash
npm run q -- "select kind, committed_at from tier1.staged_action order by created_at desc limit 1"
```
✓ `kind = cancellation`, `committed_at = NULL`; ✓ appointment still `booked`/`confirmed`.

| # | You send | Expect |
|---|---|---|
| C3 | `da` | Short confirmation, no upsell, no extra questions. |

```bash
npm run q -- "select status from tier1.appointments where id='<id>'"
npm run q -- "select outcome from tier1.reception_session order by started_at desc limit 1"
```
✓ status `cancelled`; ✓ outcome `cancelled`; ✓ the slot is free again on `/appointments`.

**Ownership check (R-8), the security half:** from a *different* phone, ask to cancel that same
appointment. ✓ Refused as not the caller's — the agent has no id for it and must not guess one.

---

## Voice variant

Call `+40 373 819 444` and run the same three flows out loud. Additional expectations:
self-identification is spoken on the `start` frame before your first word; the same stage → read-back
→ "da" → commit gate applies; first audio well under ~2 s. `tier1.reception_session.channel` is
`voice` and `tier1.voice_usage` gains rows.

## No phone / no Twilio

```bash
npx vitest run tests/e2e/whatsapp-booking.spec.ts
```
Signed webhook + mocked model against the live DB: covers booking end-to-end, the unsigned-webhook
rejection, the urgency path and handoff. Fastest smoke when the tunnel is down; it does **not**
cover reschedule or cancel.

## Where staff see the result

- `/appointments` — the booking with its channel-provenance icon; reschedule moves it, cancel frees it.
- `/dashboard` — tasks raised by urgency triage / handoff.
- `/reports` → **Operațional** — "Canale de programare" (WhatsApp bar) and "Recepția AI — conversații"
  (booked / rescheduled / cancelled / escalated) for the period.
- `/account` → **Recepție** — triage keywords, form dispatch, price disclosure toggles.

## Known gaps — expected, don't file

Outbound *voice* reconfirmation isn't built (WhatsApp only); WhatsApp reminders are deterministic
strings, not approved templates; nothing ever writes `no_show`.
