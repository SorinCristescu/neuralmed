# NeuralMed — Manual User-Testing Plan (entire app, step by step)

> Written 2026-07-22, against roadmap state 115/120 (main `d0c140f`). Each test case has an ID (TC-x.y) so pass/fail can be tracked in the checklist at the end. UI strings are quoted in Romanian as they appear on screen.

## Context

All 115/120 roadmap tasks are code-complete and covered by automated tests. What has NOT happened is a human walking through the real flows in a browser. This plan is that walkthrough: one suite per functionality, ordered so earlier suites create the data later suites need. Run it top to bottom once; afterwards, individual suites work as regression checks.

**Conventions used below**

- "Dr. account" = your physician+admin user in Practice A. "Assistant account" = a second user with clinical role `assistant`, not admin. "Patient account" = a Clerk patient-portal identity (magic link) whose email/phone matches a seeded patient.
- Expected results are marked **✓**. Anything that deviates is a finding — note the TC id.
- Suites marked **[KEYS]** need live vendor keys you may not have configured; skip and mark N/A rather than fail.
- Suites marked **[DARK]** test features behind a flag — only flip flags in a local/test environment, never production (compliance gates: Phase 9 DPIA, portability §6).

---

## Suite 0 — Environment setup (do once)

**TC-0.1 Boot the stack**

1. `cp .env.example .env.local` and fill: Clerk keys, Supabase URLs + `DATABASE_URL_TIER1/TIER2/AUDIT`, `ANTHROPIC_API_KEY`, `INNGEST_DEV=1`. Set `SUPERADMIN_CLERK_IDS` to your Clerk user id.
2. `npm install`, then `npm run dev` (app on http://localhost:3000).
3. In a second terminal: `npx inngest-cli dev` (Inngest dev UI on http://localhost:8288, discovers functions via `/api/inngest`).
   ✓ App loads at `/` with no console errors; Inngest dev UI lists the ~16 functions (heartbeat, send-reminders, generate-invoices, platform-rollup, recall-inactive-patients, etc.).

**TC-0.2 Seed data**

1. `npm run seed:mock`.
   ✓ Script completes without error. Note the seeded practice/patient names it prints — you'll reference them later.

**TC-0.3 Test identities (create as you go, listed here for reference)**

- Dr. account (Practice A): sign up in Suite 2, becomes admin+physician.
- Assistant account (Practice A): invited in Suite 3.
- Practice B Dr. account: second org, created in Suite 21 for isolation checks (use a different browser profile).
- Patient account: magic-link sign-in in Suite 17, email must equal a patient's email in Practice A.
- Superadmin: your own Clerk id via `SUPERADMIN_CLERK_IDS` (Suite 19).

---

## Suite 1 — Public pages & authentication

**TC-1.1 Landing page** — Open `/`. ✓ Landing renders; scroll cue persists; character rig centered; RO/EN switch in footer works; theme toggle in footer works. If `ELEVENLABS_API_KEY` set: Ava voice plays; if not, page stays silent with no errors.

**TC-1.2 Demo request (public → platform CRM)** — Open `/demo`. Submit with name, email, practice name. ✓ Success message in Romanian. Submit 4 times with the same email. ✓ 4th attempt is refused (flood guard: 3/day/email). The booking appears later in TC-19.8.

**TC-1.3 Sign-up** — `/sign-up` with a fresh email. ✓ Custom card (not Clerk hosted page); after verification you land on `/onboarding` (no org yet).

**TC-1.4 Sign-in + SSO** — Sign out, `/sign-in` with the same account. ✓ Lands on `/dashboard`. If Google OAuth configured on the Clerk instance, test "Continue with Google" → `/sso-callback` completes the session.

**TC-1.5 Route protection** — Signed out, open `/dashboard`, `/patients`, `/portal`, `/today` directly. ✓ Each redirects to sign-in; nothing renders.

---

## Suite 2 — Practice onboarding wizard

**TC-2.1 Complete the wizard** — As the fresh Dr. account on `/onboarding`: practice name, specialty, working hours, declare yourself physician. ✓ Each step validates (empty name refused); finishing lands on `/dashboard`; sidebar shows the full physician+admin nav (Azi, Programări, Pacienți, Medicație, Formulare, Rapoarte, Notificări, Organizație, Setări).

**TC-2.2 Starter templates seeded** — Open `/forms`. ✓ Starter templates from the catalogue exist for your specialty (these come from platform defaults — cross-checked again in TC-19.5).

**TC-2.3 Second cabinet** — Sidebar org dropdown → `/organizations/new`, create "Cabinet Test B", then switch back to Practice A. ✓ Org switcher swaps context; data from A never shows while in B and vice versa (deep isolation is Suite 21).

---

## Suite 3 — Team, roles & navigation gating

**TC-3.1 Invite an assistant** — `/account` → invite a second email; accept the invite in another browser profile; in `/account` set their clinical role to `assistant`, leave non-admin.
✓ Invite email/flow works; member list shows the role.

**TC-3.2 Assistant nav** — As the assistant: ✓ sidebar shows Azi, Programări, Pacienți, Medicație, Formulare, Rapoarte, Notificări, Organizație, Setări. ✓ NO Ask-NeuralMed launcher (physician-only). `/settings/assistant` → 404. `/settings/billing` and `/settings/operational` → blocked (admin-only).

**TC-3.3 Admin-only settings** — As Dr. (admin): `/settings/billing`, `/settings/operational` open. ✓ Operational page shows phone-AI fallback forwarding + triage keywords editor; edit a triage keyword and save; reload — persisted.

**TC-3.4 Forms guard by kind** — As the assistant (non-physician, non-admin with clinical role): open `/forms`. ✓ Clinical-note template kinds are not editable/creatable by non-physicians; admin sees non-clinical kinds only (per `features/forms/guard.ts`).

---

## Suite 4 — Patients

**TC-4.1 Create patient** — `/patients` → new patient: full name, CNP, phone (E.164), email (use an address you control — needed for the portal in Suite 17). ✓ Appears in list; search by name and by phone finds them.

**TC-4.2 Patient record** — Open `/patients/[id]`. ✓ Demographics, consent status section, lab results panel (empty), "Istoric extern" section absent (portability dark), Start Visit button present.

**TC-4.3 Consent capture** — Record/verify GDPR consent on the record. ✓ Status changes and persists on reload.

**TC-4.4 Validation** — Try creating a patient with a 12-digit CNP and an invalid phone. ✓ Both refused with Romanian error copy; nothing saved.

---

## Suite 5 — Appointments & intake

**TC-5.1 Appointments** — **Retired.** The staff calendar (schedule / cancel / reschedule) now has its own 23-case suite in [`manual-test-plan-appointments.md`](./manual-test-plan-appointments.md); this case's "refused **or** warned" expectation is replaced by the precise A-8. Run that doc instead.

**TC-5.2 Intake link** — From the appointment (or patient), generate the intake form link. Open `/intake/[token]` in an incognito window (no login). ✓ Form renders; submit answers. ✓ Responses visible on the appointment/visit in the practice app. Reuse the same token again — ✓ refused or read-only (single-use semantics).

**TC-5.3 Bad token** — Open `/intake/not-a-real-token`. ✓ Friendly Romanian error, no crash, no data leak.

---

## Suite 6 — Scribe: the core visit flow

**TC-6.1 Pre-visit brief (TASK-089)** — Only meaningful after ≥1 confirmed note exists; on the FIRST run: ✓ Brief panel above PreVisit shows an empty/none state. Re-verify after TC-6.4: ✓ brief shows headline + ICD codes + prescription lines from your last confirmed note(s), no AI-generated text.

**TC-6.2 Record a visit [KEYS: Deepgram]** — `/patients/[id]` → Start Visit → record ~30s of Romanian speech ("Pacientul acuză cefalee de trei zile…"). Stop.
✓ Status: uploading → transcribing → draft. Without `DEEPGRAM_API_KEY`, mark N/A and use TC-6.3 instead.

**TC-6.3 Manual note (no keys needed)** — On the visit page choose the manual-note path; fill the structured template fields.
✓ Fields save; draft state visible.

**TC-6.4 Confirm the note (🔴 HITL)** — Review the draft, edit at least one field, confirm.
✓ Confirmation requires explicit action; after confirm the note is read-only; visit status `confirmed`; dashboard ReviewQueue count decreases.

**TC-6.5 Visit summary** — After confirm, the plain-language summary generates (event `generate-visit-summary` — watch it in the Inngest dev UI). ✓ Summary appears on the visit and later in the portal (TC-17.2).

**TC-6.6 Offline manual-note sync** — As physician, go offline (DevTools → Network → Offline), write a manual note, go back online. ✓ `OfflineManualNoteSync` pushes it; note present after reload.

**TC-6.7 Stuck-visit sweeper** — Leave a visit in `recording`/`transcribing` >the sweep threshold, or trigger `sweep-stuck-visits` from the Inngest dev UI. ✓ Visit is moved to a recoverable state, not lost.

---

## Suite 7 — Referral letters (TASK-088)

**TC-7.1 Draft** — On a CONFIRMED visit, open the Referral panel → generate. ✓ Draft prose appears (model sees redacted content only); patient identity appears in the letter header but was merged post-model.
**TC-7.2 Edit + confirm (🔴)** — Edit the draft text, confirm. ✓ Only after confirm does the PDF link activate.
**TC-7.3 PDF** — Open `/referrals/[id]/pdf`. ✓ Letterhead PDF downloads with practice header, patient identity, your edited text.
**TC-7.4 Unconfirmed visit** — On a draft (unconfirmed) visit: ✓ Referral panel absent/disabled.

---

## Suite 8 — Medications reference

**TC-8.1 Browse/search** — `/medications`. ✓ Table loads (32k ANMDMR rows), search by commercial name and by substance works, sort and filters work, detail modal opens.
**TC-8.2 In-note usage** — In a note draft, add a prescription line referencing a medicine. ✓ Autocomplete/search pulls from the same DB.

---

## Suite 9 — Lab results (TASK-113) + lab notification (TASK-094)

**TC-9.1 Manual entry** — `/patients/[id]` → Lab results panel → add a result: test (from catalogue), value, unit, reference range AS ISSUED by the lab. ✓ Saved as draft; range shows exactly as typed; **no abnormal/normal flag anywhere in the UI** (by design — verify none appears).
**TC-9.2 Physician confirm (🔴)** — Confirm the value. ✓ Status confirmed; edit locked.
**TC-9.3 Availability notification [KEYS: Twilio]** — On confirm, tick the notify checkbox. ✓ Queued WhatsApp message contains ONLY "results available" copy — zero clinical content, no values, no test names. Without Twilio, verify the queued message body in the outbound queue/log and mark send N/A.
**TC-9.4 Assistant cannot confirm** — As assistant, open the same panel. ✓ Confirm action unavailable (treating-physician RLS).

---

## Suite 10 — Prescriptions & documents

**TC-10.1 Prescription PDF** — From a confirmed note with a prescription line, verify the patient-facing PDF (via portal in TC-17.3, or the practice-side view). ✓ Letterhead, medicine, dosage correct.
**TC-10.2 Draft-form-from-upload** — `/forms` → create from upload (if surfaced): upload a sample paper form image/PDF. ✓ Inngest `draft-form-from-upload` produces a draft template for review, never auto-publishes.

---

## Suite 11 — Practice billing & invoicing

**TC-11.1 Subscription panel [KEYS: Stripe]** — `/settings/billing`. With Stripe keys: tier, status, seat count shown; checkout/upgrade round-trips through Stripe test mode and the webhook updates status. Without keys: ✓ calm "not configured" state, no crash.
**TC-11.2 Invoices** — Trigger `generate-invoices` from the Inngest dev UI (or wait for 02:00). ✓ `/settings/invoicing` lists generated invoices; open one; `/settings/invoicing/[id]/pdf` downloads a correct PDF.
**TC-11.3 Optimization alerts (TASK-092)** — Ensure ≥1 confirmed visit from the last 60 days has no invoice. ✓ Invoicing page shows the documented-vs-billed alert card, alert-only — verify there is NO auto-create button.

---

## Suite 12 — Reports

**TC-12.1 Overview + export** — `/reports`. ✓ Revenue, scheduling, utilization sections render on seeded data; `/reports/export/[key]` downloads a well-formed file.
**TC-12.2 Trends dashboard (TASK-091)** — `/reports/dashboard`. ✓ 6-month CSS-bar trends render; numbers plausible vs. seeded data; no chart-lib network requests.
**TC-12.3 Monthly report cron** — Trigger `monthly-report` in Inngest dev UI. ✓ Report generated; if `RESEND_API_KEY` absent, email silently skipped but in-app report exists (expected degradation).

---

## Suite 13 — Tasks, notifications, feedback

**TC-13.1 Notification center** — `/notifications`. ✓ Events from your session (confirmations, tasks) listed; mark-as-read persists.
**TC-13.2 Web push [KEYS: VAPID]** — With VAPID keys set, enable push in the browser prompt; trigger any notifying action. ✓ OS-level push arrives. Without keys: ✓ no prompt/no errors.
**TC-13.3 Task list** — Dashboard TaskList: complete a task. ✓ It leaves the open list; a `patient_recall` task (from TC-14.6) shows its source label.
**TC-13.4 Feedback card (TASK-097)** — Practice age gates day-30/90 prompts; in a fresh practice ✓ no card. To test the card, adjust the practice `created_at` in dev DB to 35 days ago, reload dashboard. ✓ Day-30 structured prompt appears; submit; ✓ card disappears and does not re-prompt.

---

## Suite 14 — WhatsApp reception & patient-comms crons [KEYS: Twilio]

Without Twilio credentials mark 14.1–14.4 N/A (the webhook fails closed by design — that itself is TC-14.5).

**TC-14.1 Inbound booking** — WhatsApp the practice number: "Vreau o programare". ✓ Deterministic triage answers in Romanian; quick-reply options "1"/"2" work; a booking/task materializes for staff.
**TC-14.2 Emergency keyword** — Send a triage keyword configured in TC-3.3. ✓ Escalation path (urgent copy + staff task), no AI improvisation.
**TC-14.3 Reminders** — With tomorrow's appointment from TC-5.1, trigger `send-reminders`. ✓ Reminder message respects the 24h template window; no duplicates on a second trigger (idempotency).
**TC-14.4 Follow-ups** — Trigger `send-followups` after a confirmed visit; reply "2". ✓ `classify-followup-response` routes it; a needs-help task appears.
**TC-14.5 Webhook security (no keys needed)** — `curl -X POST http://localhost:3000/api/webhooks/twilio/whatsapp -d 'Body=test'`. ✓ Rejected (signature check, fails closed).
**TC-14.6 Recall cron (TASK-090)** — Set a patient's last visit >recallMonths ago (dev DB), trigger `recall-inactive-patients`. ✓ A `patient_recall` task appears for the physician; re-trigger — ✓ no duplicate (open-task dedupe); cap 20/physician holds.

---

## Suite 15 — Voice AI phone fallback [KEYS: Twilio voice + Deepgram + relay]

**TC-15.1 Unavailable mode** — With `VOICE_STREAM_URL` unset, call the Twilio number. ✓ Polite Romanian unavailable message, call ends cleanly.
**TC-15.2 Full loop** — With relay running (`npm run voice:relay`) and keys set: call, speak, get a response. ✓ Latency acceptable; transcript/turn logged; forwarding rules from `/settings/operational` honored.

---

## Suite 16 — Ask-NeuralMed assistant (physician-only)

**TC-16.1 Launcher gating** — Dr. sees the launcher; assistant does not (already checked in TC-3.2).
**TC-16.2 Grounded Q&A** — Ask about one of YOUR patients ("Ce tratament are <name>?"). ✓ Answer grounded in that patient's confirmed data; ask about a Practice-B patient — ✓ no data (isolation).
**TC-16.3 Settings** — `/settings/assistant` toggles persist and change behavior (e.g., disable → launcher gone).

---

## Suite 17 — Patient portal

**TC-17.1 Magic-link + auto-bind** — Sign in at the portal entry with the patient email from TC-4.1 (magic link, separate browser profile). ✓ First sign-in binds to the patient record; `/portal` shows THAT patient's data only.
**TC-17.2 Summaries** — ✓ Confirmed visit from TC-6.4 listed with its plain-language summary (TC-6.5).
**TC-17.3 Prescription PDF** — Download via `/portal/prescriptions/[id]/pdf`. ✓ Correct PDF.
**TC-17.4 Consent status** — ✓ Matches what the practice recorded in TC-4.3.
**TC-17.5 No cross-access** — Manipulate the prescription PDF URL to another id. ✓ 404/denied, never another patient's document.
**TC-17.6 Unmatched identity** — Sign in with an email matching NO patient. ✓ Calm empty state, no bind, no error leak.
**TC-17.7 Portability absent** — ✓ No "cabinete conectate" card anywhere (flag off).

---

## Suite 18 — [DARK] Cross-org portability (LOCAL/TEST ENV ONLY — never production until §6 counsel sign-off)

Setup: set `PORTABILITY_ENABLED=1` locally; create the same patient (same email, WITH CNP) in Practice B; a confirmed visit+summary in each practice.

**TC-18.1 Link second practice** — In the portal, PortabilityCard now visible. Enter a WRONG 13-digit CNP 3 times. ✓ Each refused ("CNP-ul nu corespunde"); 4th attempt → rate-limited copy ("Prea multe încercări azi"). Next day (or reset audit rows in dev), enter the CORRECT CNP. ✓ "Cabinet Test B" appears in the linked list.
**TC-18.2 No grant → nothing** — As Practice B Dr., open the patient record. ✓ "Istoric extern" shows zero foreign summaries.
**TC-18.3 Grant** — In the portal, grant Practice B access to Practice A's summaries. ✓ Consent copy names both cabinets. As Practice B Dr.: ✓ Practice A summaries now visible, labeled with the grantor practice name — summaries ONLY, never notes/labs.
**TC-18.4 Direction** — As Practice A Dr.: ✓ still sees nothing of B (grant is one-directional).
**TC-18.5 Revoke** — Portal → "Revocă". ✓ Practice B loses access immediately on next load. Re-grant → access returns; grants list shows one active grant (no duplicates).
**TC-18.6 Flag off again** — Unset the flag, restart. ✓ Card gone from portal; "Istoric extern" gone from the practice record; actions return "Funcția nu este activă" if hit directly.

---

## Suite 19 — Platform HQ control plane

Sign in with the superadmin account (your Clerk id in `SUPERADMIN_CLERK_IDS`).

**TC-19.1 Today** — `/today`. ✓ KPI tiles + onboarding funnel reflect seeded practices.
**TC-19.2 Clients** — `/clients` lists practices; open `/clients/[practiceId]` for Practice A. ✓ Detail correct; NO PHI anywhere on the platform plane (spot-check: no patient names/notes).
**TC-19.3 Users** — `/users`. ✓ Directory with URL-state filters (change filter, copy URL into a new tab — filter persists).
**TC-19.4 Databases** — `/platform/databases`: medicines + lab-test tables render; trigger a resync; `/platform/databases/anomalies` shows the queue with per-kind guidance.
**TC-19.5 Default form templates (TASK-112)** — Formulare tab → edit a starter template (JSON-first editor), publish. Create a NEW practice (or re-run starter seeding): ✓ your edited version is what gets seeded. Mark a template INACTIVE: ✓ it disappears from the practice-side starter catalogue AND cannot be resolved (kill switch).
**TC-19.6 Billing + Financial (TASK-110/111)** — `/platform/billing` read-only subscription table; `/platform/financial` MRR labeled as at-list-price ESTIMATE, churn events from the billing-events log. ✓ No edit/mutation controls anywhere.
**TC-19.7 Campaigns/CRM (TASK-115)** — `/platform/campaigns`: add a target (CUI validated, e.g. `RO12345678`); import a 3-row CSV (`,` and `;` variants) — ✓ deduped by CUI. Add the target's email to the opt-out registry, then try moving it to "contactat". ✓ Transition REFUSED (opt-out enforcement). Activity log: ✓ entries append; verify there is no edit/delete affordance on activities.
**TC-19.8 Demo bookings** — ✓ The TC-1.2 request appears in DemoBookingsList on the campaigns page.
**TC-19.9 Platform reports (TASK-114)** — Trigger `platform-rollup` in Inngest dev UI, open `/platform/reports`. ✓ Cross-client counts-only trends (verify: counts, never content).
**TC-19.10 Staff + role gating (TASK-116 push: [KEYS: VAPID])** — `/platform/settings`: invite a staff user with role `marketer`. As them: ✓ nav shows Azi, Utilizatori, Campanii, Rapoarte ONLY — `/platform/billing` and `/platform/databases` blocked. Repeat expectation-check for `financial` (Clienți+Facturare+Financiar) and `sales` (Clienți+Utilizatori). With VAPID set, enable staff push and submit a new `/demo` request. ✓ Push arrives.
**TC-19.11 Non-staff lockout** — As the plain Dr. account, open `/today`. ✓ Denied — practice users never reach the platform plane.

---

## Suite 20 — Background jobs sweep (Inngest dev UI)

Trigger each once and check for a green run + the stated side effect: `heartbeat` (ops log row), `generate-invoices` (TC-11.2), `sweep-stuck-visits` (TC-6.7), `send-reminders`/`send-followups` (TC-14.3/4), `recall-inactive-patients` (TC-14.6), `monthly-report` (TC-12.3), `platform-rollup` (TC-19.9), `sync-anmdmr`/`sync-rcp`/`check-medicines-staleness`, `sync-lab` (Synevo/MedLife). ✓ No function errors; re-triggering within the idempotency window creates no duplicates.

---

## Suite 21 — Security & isolation spot checks (the ones a browser can prove)

**TC-21.1 Cross-practice** — Practice B Dr. pastes a Practice A patient URL `/patients/[id]` and a visit URL. ✓ 404/denied for both.
**TC-21.2 Portal RLS** — Already covered by TC-17.5/17.6 — confirm both passed.
**TC-21.3 Role escalation** — Assistant pastes `/settings/billing`, `/settings/operational`, `/settings/assistant` URLs directly. ✓ All blocked (not just hidden from nav).
**TC-21.4 Platform/PHI wall** — On every platform page visited in Suite 19: ✓ zero patient names, note text, or clinical values anywhere.
**TC-21.5 Audit trail** — After the session, in the dev DB: `select action, count(*) from audit.access_log group by 1 order by 2 desc;` ✓ Rows exist for patient reads, note confirms, portal reads; and (if Suite 18 ran) `link_attempt.write`, `grant.write`, `grant.delete`, `foreign_summary.read`.
**TC-21.6 Public form hardening** — On `/demo`, fill the hidden honeypot field via DevTools and submit. ✓ Silently dropped (no booking created).

---

## Suite 22 — GDPR operator tooling (terminal, not browser)

**TC-22.1 Patient export** — `node --env-file=.env.local --import tsx scripts/export-patient-record.mts <patientId>`. ✓ Package under `exports/` with MANIFEST.json checksums; contains that patient's tier2 record, appointments, intake (via appointment join), conversations, audit slice — and nothing from other patients. ✓ A `patient.export` audit row was written. Confirm `exports/` is gitignored (`git status` clean).
**TC-22.2 Practice export** — Same with `scripts/export-practice-offboarding.mts <practiceId>` on Practice B. ✓ 20 sections + manifest; `practice.export` audit row.

---

## Results checklist

Copy this table and mark each: **P** pass / **F** fail (note TC + what you saw) / **N/A** (keys/flag not available).

| Suite | Scope                        | Result |
| ----- | ---------------------------- | ------ |
| 0     | Environment & seed           |        |
| 1     | Public + auth                |        |
| 2     | Onboarding                   |        |
| 3     | Roles & nav gating           |        |
| 4     | Patients                     |        |
| 5     | Appointments & intake        |        |
| 6     | Scribe visit flow            |        |
| 7     | Referral letters             |        |
| 8     | Medications                  |        |
| 9     | Lab results                  |        |
| 10    | Prescriptions & documents    |        |
| 11    | Practice billing             |        |
| 12    | Reports                      |        |
| 13    | Tasks/notifications/feedback |        |
| 14    | WhatsApp + comms crons       |        |
| 15    | Voice fallback               |        |
| 16    | Assistant                    |        |
| 17    | Patient portal               |        |
| 18    | Portability [DARK]           |        |
| 19    | Platform HQ                  |        |
| 20    | Background jobs              |        |
| 21    | Security & isolation         |        |
| 22    | GDPR exports                 |        |

**Suggested order & effort**: Suites 0–13 in one sitting (~3–4 h, no external keys needed except AI). Suites 14–15 when Twilio/Deepgram keys exist. 16–22 second sitting (~2 h). Total ≈ 6 h for full coverage.

**What this plan deliberately does NOT cover** (already proven by automated tests, or founder-gated): RLS internals beyond browser-observable behavior (isolation test suites cover them), STT accuracy benchmarking (TASK-029), iPhone capture interruptions (TASK-030 — run `/dev/capture-test` on a deployed URL from a real iPhone), SIUI export (blocked on the real format), Lighthouse/bundle numbers (staging deploy), screen-reader pass (separate a11y session).
