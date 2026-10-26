# Pilot onboarding runbook (TASK-086)

The end-to-end checklist for taking a signed pilot practice from "yes" to
first confirmed note. The sales moment is `docs/demo-script.md` (run it
FIRST — this runbook starts after the demo lands). Companion compliance
docs: `docs/compliance/dpia.md`, `docs/compliance/dpa-register.md`,
`docs/runbooks/gdpr-requests.md`.

## T-4 weeks — the long-lead items (start the day they sign)

- [ ] Premium only: a Twilio Voice number for the phone fallback +
      carrier-forwarding validation per `docs/runbooks/phone-forwarding.md`.
- [ ] DPA signed with the practice (NeuralMed = processor; the practice =
      controller). Counsel status per `docs/compliance/dpia.md` §5.

## T-1 week — account + configuration (founder-assisted, one session)

- [ ] Practice account created; owner-physician signs up, onboarding wizard:
      profile → team invites (each physician with specialty) → forms
      (upload their current note form → AI draft → review → publish) →
      operational (hours, visit types, prices, CNAS details) → billing
      (14-day Professional trial covers the pilot start).
- [ ] Per-physician availability grids filled.
- [ ] Urgency keywords reviewed with the practice (Settings → Operațional)
      — walk through the seeded list; add practice-specific phrases. Do NOT
      remove seeds during onboarding.
- [ ] Push notifications enabled on staff devices (bell → permission).
- [ ] iOS capture rehearsal on the physician's actual phone: record 30s,
      lock the screen mid-recording, resume — verify the resume banner.

## Consent flow — what the staff must understand (say it in their words)

1. **Audio consent is per-patient and blocking**: the scribe will NOT start
   recording without an active `audio_recording` consent on file. Collected
   once, in office (patient record → consents), revocable any time.
2. **Existing patients**: no bulk import — consents collect naturally at
   each patient's next visit (PRD Open Question 7). First weeks = every
   visit starts with the 30-second consent step.
3. **Phone reception**: reminders (e-mail) ride the appointment
   relationship — the reception bot always identifies itself as automated
   and 112 escalation is deterministic.
4. **The patient portal** is opt-in via magic link; plain-language visit
   summaries are not sent — they come with the patient portal.

## Week 1–3 — white-glove (the retention window)

- [ ] Founder present (physically or on call) for the first live scribe day.
- [ ] Daily: check the extraction-quality report (Reports → Calitatea
      extragerii). **Below 70% unedited+lightly-edited = incident, not a
      data point** (vision § Success Metrics): tune the form's
      aiInstructions, check audio placement, review Deepgram vocabulary.
- [ ] Verify the funnel events landed in PostHog (docs/runbooks/alerting.md
      §3) — `draft_confirmed` with buckets is the number that matters.
- [ ] Reminders + follow-ups observed live for at least one real appointment
      cycle (memento e-mail T-24h → visit → summary → follow-up).
- [ ] Day ~21: structured feedback conversation; candidates for the
      case-study pipeline noted.

## Rollback / exit (never trap a pilot)

Cancellation never deletes data: `docs/runbooks/offboarding-export.md` —
export first, freeze, 90-day grace. Say this UP FRONT; it closes deals.
