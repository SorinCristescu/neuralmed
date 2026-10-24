# Manual test plan — Programări (appointments)

> Written 2026-10-12 against `main` + the uncommitted patient-record work.
> Scope: the staff calendar only — schedule, cancel, reschedule. Case ids **A-x**.
> Expected results are marked **✓**; anything else is a finding, note the id.
>
> This doc replaces `manual-test-plan.md` Suite 5's TC-5.1 (whose expected result
> was "refused **or** warned" — not a test). TC-5.2 / TC-5.3 (intake tokens) stay
> where they are. Pre-flight `TC-0.1`, `TC-0.3` and `TC-0.4` are reused by id from
> `manual-test-plan-reception-assistant-scribe.md` rather than copied.
>
> The reception agent's booking path (WhatsApp / voice, two-phase staged writes) is
> **not** here — see `reception-booking-runbook.md`.

## Prerequisites

`npm run dev` only. No tunnel, no redaction sidecar, no telephony, no voice relay.
The Inngest dev server is needed for **A-22 alone**:

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest   # UI :8288
```

Practice under test: **Cabinet Dr. House** (`org_3G6MokCrUmOnjKfXCD0hma4ZLjf`,
premium, cardiologie), signed in as the founder (physician + admin). Seed first:

```bash
npm run seed:mock                                                    # FIRST — see trap 10
node --env-file=.env.local --import tsx scripts/seed-appointments.ts --weeks 2 "Cabinet Dr. House"
```

Verify the shape before clicking anything:

```bash
npm run q -- "select (starts_at at time zone 'Europe/Bucharest')::date d, status, count(*) from tier1.appointments a join tier1.practices p on p.id=a.practice_id where p.name='Cabinet Dr. House' and starts_at > now() group by 1,2 order by 1"
npm run q -- "select status, count(*) from tier1.appointments a join tier1.practices p on p.id=a.practice_id where p.name='Cabinet Dr. House' and starts_at < now() group by 1"
```

✓ 10 weekdays populated; ✓ both `booked` and `confirmed` present in the future;
✓ `completed` and `no_show` both present in the past (A-15 / A-20 need them).

---

## Traps — read this before filing anything

Every item below is known-by-design. Filing one is a wasted round trip.

1. **Quick-book accepts any time** — 03:00, Sundays, inside a doctor's time off. The
   staff calendar never calls `listSlots`; the shaded working hours come from
   `localStorage` (`nm-calendar-prefs`, `calendar/context.tsx:28-52`), per-device,
   not practice config. A-10 / A-11 assert this.
2. **Reschedule has no availability or time-off check either**, does not reset
   `reminder_t24_sent_at` / `reminder_t2_sent_at` (A-22), and does not re-run the
   form-assignment engine (A-23).
3. **Cancel is completely silent** — no patient notification, no audit row, no
   Inngest event. The appointment INSERT is unaudited too; only the tier2
   `patient.read` / `patient.write` rows appear.
4. **Cancelled appointments vanish** from the calendar rather than greying out, and
   the slot is instantly re-bookable (`appointments.ts:188`). Confirm with
   `npm run q` before assuming data loss.
5. **Where the statuses come from:** `confirmed` from reception's «Confirmă» or a
   plain «da» to a reminder (`handleReminderReply`, `reception/server/reconfirm.ts`);
   `no_show` from the no-show sweep (`schedule/server/no-show.ts`); `completed` when
   a consultation on the appointment is completed.
6. **Changing the visit type can silently change the selected physician**
   (`dialogs.tsx:127-133`). Deliberate — the alternative was submitting an
   ineligible physician.
7. **A drag onto an occupied slot visibly moves, then snaps back.** That flash is
   the optimistic update rolling back (`calendar/context.tsx:239-294`), not a
   rendering bug.
8. **Re-running `seed-appointments.ts` does not restore an appointment you
   cancelled** — its `(physician, startsAt)` is still in the `taken` set
   (`seed-appointments.ts:173-180`, no status filter). Cancel freely, but the slot
   stays gone for the session unless you re-book it by hand.
9. **Reschedule keeps the same appointment id.** There is no cancel+rebook pair in
   the DB to look for.
10. **The 12:00 slot may be missing on some days.** `seed-mock-data.ts:627-630` uses
    08:00 / **12:00** / 16:30 and `seed-appointments.ts:36-42` also uses **12:00**,
    so the latter's "cannot collide" header comment is wrong for that one slot. Both
    treat the clash as a skip, not a failure — look for `! … already there/skipped`
    in the seeder output before suspecting the calendar.
    *Verified 2026-10-12: it did **not** bite — the two seeders happened to assign
    12:00 to different physicians (`seed-appointments` → Dr. Rădulescu,
    `seed:mock` → the founder), so the run reported `70 created, 0 skipped`. The
    hazard returns if physician ordering changes.*

**Already covered by `npm run test:isolation`** — do not retest by hand:
cross-practice physician → GONE and unknown visit type
(`tests/isolation/schedule-booking.test.ts:371`), frozen `no_show` reschedule
refusal (`:302`), CONFLICT with alternatives (`:175`), reschedule / cancel practice
scoping (`:210`), concurrent same-phone → one patient stub (`:330`), cancelled frees
the slot and time off subtracted (`schedule-slots.test.ts:186`, `:241`).

---

## Suite A1 — Views (do first, proves the seed landed)

**A-1 Routes and all five views** — Open `/schedule`.
✓ Redirects to `/appointments`. Then walk `?view=day`, `week`, `month`, `year`,
`agenda`.
✓ Each renders the seeded appointments; no empty states, no crash on `year`
(the year view fetches the whole year up front, so it is the one most likely to
break); the week view's scrollport lands on working hours, not midnight.

**A-2 Per-physician filter and channel provenance** — Filter to each physician.
Verified seeded shape as of 2026-10-12:

| Physician | From `seed-appointments` | Plus `seed:mock` (coming week only) |
|---|---|---|
| **Dr. Elena Rădulescu** | 09:00, 10:30, 12:00, 14:00, 15:30 — all 10 weekdays | 08:00, 16:30 |
| **Sorin Cristescu** (founder — you) | 10:30, 14:00 only | 08:00, 12:00, 16:30 |

✓ Filtering to Dr. Rădulescu shows a **full** day, the founder a **sparse** one —
that asymmetry is deliberate (`seed-appointments.ts:197`) so the filter visibly does
something. Note it is the *second* physician who carries the full grid, not you.
✓ Channel icons differ per row (staff / whatsapp / phone_ai).
✓ `confirmed` rows render distinctly from `booked`. (Those badges exist *only*
because the seeder wrote them — trap 5.)

**A-3 Calendar prefs are device-local, not practice config** — Open the gear
("Preferințe calendar"), change the working-hours shading and visible hour range.
✓ Persists across a reload. ✓ Open the same URL in an incognito window → factory
defaults (Mon–Fri 8–18, Sat 9–13, visible 7–19) are back. ✓ `npm run q` shows
nothing changed in `tier1`. Looks like a bug, is trap 1.

---

## Suite A2 — Scheduling

**A-4 Quick-book happy path** — Click an empty 15-minute strip tomorrow (aria-label
`Programează la HH:MM`); the dialog should open pre-filled with that date and time.
Enter a new patient name and `+40721111222`, pick a visit type, submit.
✓ Success toast; ✓ the block appears in the grid;
✓ `npm run q -- "select status, channel from tier1.appointments order by created_at desc limit 1"`
shows `booked` / `staff` (channel is forced server-side at `actions.ts:57`, never
client-supplied).

**A-5 Patient resolution and the bare-stub rename** — Book again for the **same
phone**, this time with a fuller name (e.g. "Ion Popescu Marin").
✓ `npm run q -- --t2 "select count(*), max(full_name) from tier2.patients where phone='+40721111222'"`
returns **exactly 1** row, and `full_name` is now the fuller version. An unknown
phone creates a stub; a later booking that supplies a better name renames it
(`appointments.ts:385-399`) — but only while the record is still a bare stub. A
claimed or clinical record keeps its stored name.

**A-6 Name and phone validation** — Try `0721` as the phone.
✓ Server VALIDATION refusal (regex `/^\+?\d{6,15}$/`). Now clear the name, then the
phone.
✓ Client-side refusal and **the server is never called** — confirm in the Network
tab that no POST leaves the browser, and that no row was created. The server's
empty-name branch is unreachable from this dialog by design.

**A-7 Booking in the past** — Yesterday 10:00.
✓ VALIDATION refusal ("Nu se poate programa în trecut."), nothing created. The
boundary is `now - 60s`, so "one minute ago" is deliberately still allowed.

**A-8 Conflict and alternatives** *(replaces TC-5.1)* — Book the exact seeded 12:00
slot for the lead physician.
✓ CONFLICT refusal naming **up to 3** alternative times (`alternativesFor`,
`appointments.ts:99`, 7-day lookahead). ✓ Booking one of the offered alternatives
succeeds. The authority here is the GiST exclusion constraint
`appointments_no_double_booking` (migration 0015), not application code — so this
holds under concurrency too.

**A-9 Visit-type change re-derives the physician** — **Partially N/A today.** All
three active visit types are `cardiologie` (`Consultație cardiologie` 30 min,
`Control cardiologie` 20 min, `Consultație de urgență` 45 min), and both physicians
hold that specialty, so switching type cannot currently change the physician.
✓ Verify the benign half: switching visit type keeps the physician and updates the
duration (20 / 30 / 45 min blocks render at different heights).
To exercise the real probe, add a visit type in another specialty (e.g.
`diabet_si_nutritie`, which no member of this practice holds) and retry:
✓ the Medic select silently moves to the first eligible physician with no toast
(trap 6), and for a specialty nobody holds, ✓ "Niciun medic cu specialitatea …"
appears and submit is blocked client-side.

**A-10 Out-of-hours booking is accepted** *(gap probe)* — Book 21:00 on a weekday,
then 11:00 on a Sunday.
✓ **Both succeed.** Expected — trap 1. Note how the blocks render outside the
shaded range.

**A-11 Booking inside time off is accepted** *(gap probe)* — Needs a
`tier1.member_time_off` row; there is no UI for it, so insert one with admin SQL (or
skip and mark N/A). Book inside that window.
✓ Accepted. Expected — trap 1. Contrast with A-8: an overlapping *appointment* is
refused by the DB, but time off is not consulted at all on this path.

**A-12 Re-booking a cancelled slot** — Run after A-13. Book the exact slot you
cancelled.
✓ Succeeds. Cancelled rows are excluded from the exclusion constraint and from the
calendar query (trap 4).

---

## Suite A3 — Cancellation

**A-13 Two-click confirm** — Open a seeded appointment, click "Anulează
programarea".
✓ The label flips to "Sigur anulați?" and **nothing is cancelled yet**. Close the
dialog, re-open it.
✓ The button is disarmed again (state resets on close, `dialogs.tsx:448-451`) — the
appointment survived. Now click twice.
✓ The row becomes `cancelled` and **disappears from every view** (not greyed out).
Verify: `npm run q -- "select status from tier1.appointments where id='<id>'"`.

**A-14 Cancel notifies nobody** *(gap probe)* — Immediately after A-13:
✓ `/notifications` has no new entry; ✓ the Inngest dev UI shows no new run;
✓ `audit.access_log` gained only the calendar's own `patient.read` — no
`appointment.*` row at all.
Expected — trap 3. Worth a product decision, not a bug report: a patient who booked
by WhatsApp is never told their appointment was cancelled.

**A-15 A completed appointment cannot be cancelled** — Navigate back a week to a
seeded `completed` row and open it.
✓ The footer buttons are absent entirely for `completed` / `no_show`
(`dialogs.tsx:546`). If you reach the action another way, the server refuses with
CONFLICT ("O consultație finalizată nu se poate anula.") and the status is
unchanged. *Requires `npm run seed:mock`.*

Note the asymmetry worth recording: a `no_show` **can** be cancelled, and a
`cancelled` row can be "cancelled" again as an idempotent no-op. Only `completed` is
truly frozen against cancellation.

---

## Suite A4 — Rescheduling

**A-16 Dialog reschedule mutates in place** — Open an appointment, "Mută", pick a
new date and time.
✓ `npm run q -- "select id, starts_at, ends_at, ends_at - starts_at dur from tier1.appointments where id='<id>'"`
shows **the same id**, the new window, and an unchanged duration. There is no
cancel+create pair (trap 9), so channel, reminder stamps and form assignments all
survive the move.

**A-17 Duration comes from the row, not the visit type** *(optional)* — Only if
visit-type duration is editable in your build. Change a visit type's
`duration_min`, then reschedule an **older** appointment of that type.
✓ It keeps the duration it was booked with (`appointments.ts:603-605`), so changing
a visit type never silently re-lengthens history.

**A-18 Drag and drop** — Press on an appointment block and move less than 8px.
✓ The details dialog opens instead of moving it (8px activation distance,
`dnd.tsx:43` — this is what keeps plain clicks working). Now drag properly onto an
empty slot in the week view, and separately onto a different day cell in the month
view.
✓ The week drag sets day **and** time; the month drag changes the day and **keeps**
the time; both persist after a reload.

**A-19 Optimistic rollback on a drag conflict** *(gap probe)* — Throttle the network
in devtools, then drag an appointment onto an occupied slot.
✓ The card moves immediately, then **snaps back**, and a CONFLICT toast appends
"Libere: …" with the alternatives. ✓ A reload confirms the original time.
Expected — trap 7. The rollback is conditional: it only undoes the move if the row
still holds exactly the optimistic value (`calendar/context.tsx:258-267`), so a
concurrent real change is not clobbered.

**A-20 Frozen statuses are not movable** — Back a week, try to drag a seeded
`completed` and a `no_show` row.
✓ Neither is draggable at all (`dnd.tsx:131-137`); ✓ dialog reschedule on them is
refused server-side with CONFLICT ("Programarea nu mai poate fi mutată.",
`appointments.ts:576-584`). Same for `cancelled`. *Requires `npm run seed:mock`.*

**A-21 Reschedule into time off / outside hours is accepted** *(gap probe)* — Move
an appointment to 04:00, and into the A-11 time-off window.
✓ Both accepted — reschedule performs no availability check whatsoever. Expected —
trap 2. Run this late: it leaves junk that makes later screenshots confusing.

**A-22 Reminder stamps survive a reschedule** *(gap probe — the one worth filing)*

1. Ensure an appointment sits ~24 h out.
2. In the Inngest dev UI, trigger `send-reminders`.
3. Confirm the stamp landed:
   ```bash
   npm run q -- "select id, starts_at, reminder_t24_sent_at, reminder_t2_sent_at from tier1.appointments where reminder_t24_sent_at is not null order by reminder_t24_sent_at desc limit 3"
   ```
   ✓ `reminder_t24_sent_at` is set. **No Twilio keys needed** —
   `src/inngest/send-reminders.ts` claims rows by stamping them *in the same UPDATE
   that selects them*, so the stamp persists even when the send fails. That is
   deliberate (at-most-once), and it is what makes this probe cheap.
4. Now reschedule that appointment 5 days out and re-query.
   ✓ The stamp is **cleared** (#52), so `send-reminders` reminds the new time.

Since ticket #73 the memento is ONE e-mail 24 h before, at every cabinet; there is
no T-2 reminder and `reminder_t2_sent_at` is no longer written. A Programare booked
inside the last 24 h is stamped without a memento (its confirmation just went).

**A-23 Reschedule does not re-run form assignment** *(gap probe)* — Before and after
a reschedule:

```bash
npm run q -- "select count(*) from tier1.intake_tokens where appointment_id='<id>'"
npm run q -- --t2 "select count(*) from tier2.form_assignment where appointment_id='<id>'"
```

✓ Both unchanged. `assignForAppointment` runs inside the booking funnel only
(`appointments.ts:519`), even though its own idempotency comment anticipates
reschedule as a re-trigger. Pre-visit forms therefore keep pointing at the original
appointment context.

---

## Out of scope here

- **Cross-practice isolation** — not reachable from the browser (`QuickBookDialog`
  only lists the current practice's physicians); covered at
  `tests/isolation/schedule-booking.test.ts:371`.
- **`MAX_WINDOW_DAYS = 62`** — a `listSlots` guard on the reception / assistant
  path, not the staff calendar.
- **Role gating** (`canSchedule`, `capabilities.ts:23` = `clinicalRole !== "none"`)
  — needs a second identity; founder-only session.
- **Reception and assistant booking** — `reception-booking-runbook.md` (mind the
  3-writes-per-caller-per-hour limit and the 30-minute stage TTL) and cases
  `M-6` / `M-7` in `manual-test-plan-reception-assistant-scribe.md`.

## Results checklist

| Cases | Area | Pass / Fail / N-A |
|---|---|---|
| A-1 … A-3 | Views, filters, device-local prefs | |
| A-4 … A-9 | Booking: happy path, patient resolution, validation, conflict | |
| A-10 … A-12 | Booking gap probes + re-book a cancelled slot | |
| A-13 … A-15 | Cancellation incl. the silent-cancel probe | |
| A-16 … A-18 | Reschedule: dialog, duration, drag and drop | |
| A-19 … A-21 | Rollback, frozen statuses, no availability check | |
| A-22, A-23 | Reminder stamps, form assignment | |

Estimated **70–80 min** for the full suite.
