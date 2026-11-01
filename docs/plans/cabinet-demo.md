# Demo cabinet ("Cabinet demo"): implementation plan

> On approval, save this file as `docs/plans/cabinet-demo.md`. **No
> implementation in this session.**

## Context

NeuralMed has to be shown to doctors and stakeholders in a realistic,
working cabinet, without touching any real account, patient, message or
metric. Today the only option is seeding the founder's own practice. That is
risky:

- crons send real WhatsApp messages and e-mails to mock phone numbers, and
  some of those ranges are real Romanian mobile numbers;
- clinical notes can never be deleted, so a demo can never be reset;
- mock activity pollutes the HQ dashboards.

**Goal:** every organization, every NeuralMed staff member and every invited
prospect gets a **demo cabinet** with:

- **20 fully documented patients:** Fișă, history, treatments, tests,
  documents, consents, past consultations;
- **10 days of appointments starting today;**
- **4 personas:** owner-doctor (admin), second doctor, assistant,
  receptionist. A **role switcher** on the Organizație screen shows what each
  role can see and do;
- **the real AI scribe**, with 4 downloadable consultation recordings played
  from a phone into the microphone;
- **a built-in CNAS simulator.**

It is reset to the same clean state, re-dated to today, every night.

### Decisions taken

| Topic | Decision |
|---|---|
| Isolation | **Separate demo deployment and database** (`demo.neuralmed.ro`): its own Supabase project and storage, and no WhatsApp, e-mail, billing or Twilio keys |
| Who | **One demo cabinet per organization**, plus one per **platform staff member**, plus **temporary prospect** demos |
| Reset | **Full reset every night**: the same 50 patients, all dates shifted to stay current |
| Role switch | You **become the demo persona**: their patients, schedule and permissions |
| Scribe | **Real AI pipeline** (transcription, redaction, note draft), with a daily cost cap |
| Audio | **4 Romanian consultations generated with AI voices** (doctor and patient), from scripts reviewed by you |
| Specialties | **Cardiologist** (owner) and **family doctor** |
| CNAS | **Built-in simulator** in the demo app; no clinic program needed |
| Entry | **"Deschide cabinetul demo"** button in the real app, opening the demo with the same sign-in |

## What exists, to reuse

| Need | Existing piece |
|---|---|
| Fake members without Clerk users | `scripts/seed-mock-data.ts` (`upsertMockMember`, fake `user_mock_*` ids) |
| Full patient records | `scripts/seed-patient-record.ts`, `patient-record-profiles.ts` (6 cardiology profiles), `patient-record-extras.ts` |
| Appointments inside availability | `scripts/seed-appointments.ts`, the slot engine `src/features/schedule/server/slots.ts` |
| Relative-time demo seed | `src/lib/demo/seed.ts` (statuses around "now"; `scripts/docs/seed-demo.ts` was removed in #181) |
| Effective identity everywhere | `getPracticeContext` (`src/lib/auth/context.ts`); role and isAdmin come from the `members` row; 109 call sites, so one override point |
| RLS follows the context | `runWithPracticeContext` sets `app.member_id/role/is_admin`, so switching persona switches visibility automatically |
| Feature gates | `requireTier` reads `practices.subscription_tier`/`billing_status`, so the demo seeds `premium`/`active` |
| CNAS fake logic | `services/cnas-mock/server.ts` rules; `src/features/cnas/server/calls.ts` |
| AI voice generation | `scripts/generate-voice.ts` (ElevenLabs TTS to mp3) |
| WhatsApp transport seam | `sendPracticeWhatsApp(…, transport)` in `src/features/reception/server/messages.ts` |

## Architecture

```
app.neuralmed.ro (real)                     demo.neuralmed.ro (Vercel project "neuralmed-demo")
  "Deschide cabinetul demo" ───────────────▶  same repo, env DEMO_MODE=1
  Clerk (same instance, shared session) ◀──▶  Clerk
  Supabase PROD                               Supabase DEMO (own project: DB + storage)
  Twilio / Resend / Stripe                    none configured  +  code-level no-op sinks
  Inngest app "neuralmed"                     Inngest app "neuralmed-demo": demo-reset + scribe only
                                              ElevenLabs + Anthropic (scribe), with a daily cap
                                              redaction sidecar (existing Fly service)
```

**One codebase, two deployments.** A single flag, `DEMO_MODE=1`, turns on the
demo behaviour. It is enforced in code as well as in configuration, so a
leaked key could still never send anything.

## Step-by-step implementation

### Step 1: The `DEMO_MODE` switch and safety rails (no demo features yet)

1. Add `src/lib/demo/mode.ts`:
   - `isDemo()` reads `DEMO_MODE=1`.
   - `assertNotDemo()` guards real-only paths.
   - It throws at build time if `DEMO_MODE` is set while the production
     database URL points at the prod project. Compare the project ref in the
     URL against an env allowlist.
2. **Outbound sinks.** When `isDemo()` is true, these become no-ops that
   return "sent: simulated" and log a line:
   - WhatsApp: the `sendPracticeWhatsApp` transport, `sendTwilioWhatsApp`;
   - e-mail: `sendViaResend`, `sendAdminEmail`;
   - web push;
   - Twilio provisioning, number reconciliation and voice;
   - PostHog (`trackServer`).
   - Unit test: with demo mode on, no fetch to Twilio, Resend or PostHog
     happens.
3. **Inngest.** In demo mode, `src/app/api/inngest/route.ts` registers only:
   - `process-visit-recording`, the STT webhook path, `sweep-stuck-visits`
     (its push is a no-op);
   - `generate-visit-summary` (WhatsApp is a no-op);
   - the new `demo-reset`.
   Reminders, invitations, follow-ups, recall, invoices, monthly report,
   rollup, the medicine/lab syncs and the CNAS expiry job are **not
   registered**.
4. **Billing.** Hide Stripe surfaces in demo mode, and have
   `evaluateTierGate` treat demo practices as premium/active.
5. **UI.**
   - A permanent "MOD DEMO · datele sunt fictive · se resetează în fiecare
     noapte" banner, rendered in the practice layout inside the keyed column.
   - The real app's patient portal and kiosk routes are disabled in demo
     mode.

### Step 2: The demo environment (infrastructure; mostly human steps)

1. **Supabase project `neuralmed-demo`** (EU region):
   - apply all `db/migrations` in order;
   - create the roles exactly as in production.
2. **Reference data loader** `scripts/demo/load-reference.ts` (`--target
   demo`). It copies from production **only non-PHI tier1 reference tables**:
   - `icd10_codes`
   - `medicines` and its price and reimbursement tables
   - `lab_tests`
   - `terminology*`, `specialty`
   - `platform_form_templates`
   It refuses any table on a PHI denylist. Rerun it monthly, or after the
   reference syncs.
3. **Vercel project `neuralmed-demo`:**
   - same repo, deploys from `main`;
   - env: `DEMO_MODE=1`, the demo DB URLs, demo Supabase storage keys, Clerk
     keys (same instance), Anthropic and ElevenLabs keys, the redaction
     sidecar URL and token, `DEMO_AI_DAILY_CAP`;
   - **no** Twilio, Resend, Stripe, VAPID or PostHog keys.
4. **Domains and Clerk:**
   - put `app.` and `demo.` under the same root domain, so the Clerk session
     is shared;
   - otherwise configure `demo` as a Clerk **satellite domain**;
   - the demo app's Clerk webhooks are **not** pointed at the demo
     deployment, so it never mirrors real organizations.
5. **Inngest app `neuralmed-demo`**, with its own signing keys.
6. **Process change:** every future migration is applied to **both**
   databases. Add this to `docs/plans/signing-cnas-implementation-plan.md` §7
   and to the release checklist.

### Step 3: Tenancy in the demo app: who gets which cabinet

1. Migration (applied to both databases; harmless in production): add
   `tier1.practices.demo_owner`:
   - an org id, a `staff:<userId>`, or a `prospect:<id>`;
   - plus `demo_seed_version` and `demo_seeded_at`.
2. **Resolution in demo mode.** `getPracticeContext` → `resolveDemoPractice()`:
   - **The user has an active Clerk organization:** use that org's demo
     cabinet, keyed by the real `clerk_org_id`. Its name is "<Nume cabinet> ·
     Demo".
   - **The user is platform staff with no organization** (via
     `platform-capabilities`): use their personal demo cabinet.
   - **The user is a prospect:** use their prospect cabinet. A prospect is a
     Clerk user with public metadata `{ demoProspect: { id, expiresAt } }`.
   - If the cabinet doesn't exist yet, create and seed it lazily (Step 5),
     showing a "Pregătim cabinetul demo…" screen for a few seconds.
3. **Every real user** who opens a demo cabinet gets a `members` row with
   `isAdmin=true`. They don't act as that row: they act as a **persona**
   (Step 4). The real Clerk user id is still recorded on every audit row.

### Step 4: Personas and the role switcher

1. **Four persona members**, seeded per cabinet with fake Clerk ids
   `demo_persona_*`:

   | Persona | Name (fictional) | Role | Admin |
   |---|---|---|---|
   | Admin + Medic (default) | Dr. Ana Pop, cardiolog | physician | yes |
   | Medic | Dr. Ioana Marin, medicină de familie | physician | no |
   | Asistent | Elena Dobre | assistant | no |
   | Recepție | Maria Ilie | receptionist | no |

2. **Switching.** The server action `switchDemoPersona(persona)`:
   - checks demo mode and that the persona belongs to this cabinet;
   - sets a signed, httpOnly cookie `nm_demo_persona`, scoped per user and
     cabinet;
   - calls `router.refresh()`.
3. **Resolving.** In demo mode, `getPracticeContext` returns the
   **persona's** `memberId`, `isAdmin` and `clinicalRole`, plus
   `clerkUserId` = the real user, for the audit.
   - Because RLS, the navigation capabilities and every permission check
     already flow from this context, the whole app changes.
   - This includes the physician-scoped Fișă, which uses `app.member_id`.
4. **Switcher UI:**
   - an Organizație → **Demo** tab, gated on the **real** user being in a
     demo cabinet, not on the persona's admin flag;
   - plus a compact switcher inside the MOD DEMO banner, so you can switch
     back from Recepție, which has no Organizație access;
   - each persona card says in one line what that role can do.
5. **Tests:**
   - each persona sees exactly the screens and records its role allows;
   - a receptionist cannot open a Fișă;
   - an assistant cannot sign notes;
   - doctor 2 does not see doctor 1's notes.
   Reuse the isolation-test patterns.

### Step 5: The demo blueprint and seeder (the 50 patients and the calendar)

1. **`src/lib/demo/blueprint/`**: deterministic, versioned data, with every
   date stored as an **offset from "today"**:
   - **20 patient profiles:**
     - 10 cardiology: the 6 existing profiles, adapted to fictional
       identities, plus 4 new;
     - 10 family medicine: hypertension, diabetes, a child vaccination
       follow-up, respiratory infection, a sick-leave case, a CNAS referral
       case, and so on.
   - **Identities:** fictional names, checksum-valid CNPs in a reserved test
     pattern, phones `+40 700 000 0xx`, e-mails `@example.com`. Patients with
     even and odd CNP endings exercise the CNAS simulator's insured and
     not-insured paths.
   - **Each patient has:**
     - consents (all three, so the scribe is allowed);
     - insurance;
     - allergies, history, current medication, supplements;
     - 1–4 past **confirmed** consultations with notes, ICD-10 codes,
       prescriptions and prescription lines, vitals, diagnoses;
     - lab results, plus 1–2 PDF lab documents;
     - issued documents (a letter, a referral, a certificate where
       relevant);
     - form submissions, WhatsApp-style conversations (simulated), tasks;
     - draft invoices.
   - **Some states are kept on purpose:** 2 visits in `draft_ready`, to show
     review, and pending patient-proposed updates.
   - **The 4 scribe patients** (Step 7) each have an appointment **today**
     with their doctor, so "Începe consultația" is shown.
   - **Calendar:** working hours Monday to Friday 08:00–16:00 for both
     doctors; 10 days of appointments from today at about 50% fill, using
     each doctor's visit types.
     - Statuses spread realistically.
     - Today's past slots are `completed` or `confirmed`, never left as
       `booked` before now. No cron is involved here; this simply keeps the
       story consistent.
2. **`src/lib/demo/seed.ts`** turns `seedDemoCabinet(practiceId, today)` into
   rows:
   - It writes through the normal tier1 and tier2 clients in one transaction
     per area, with bulk inserts.
   - It reuses the record shapes of `seed-patient-record.ts`; factor the
     shared builders out of the scripts into `src/lib/demo/builders/*`.
   - **Target:** under 5 seconds per cabinet.
   - Static files (lab PDFs, issued-document PDFs) are uploaded once to the
     demo bucket under `demo-blueprint/v<N>/…` and referenced by every
     cabinet.
3. **The nightly reset** is an Inngest cron `demo-reset` at 03:00
   Europe/Bucharest, in the demo app only:
   1. As the demo DB admin role, **TRUNCATE** every practice-scoped tier1
      and tier2 table. Row triggers such as `forbid_record_mutation` do not
      fire on TRUNCATE. **Reference tables are kept.**
   2. Delete the per-cabinet storage prefixes, such as uploaded recordings.
   3. Re-seed cabinets **lazily on next access**, so idle organizations cost
      nothing. Re-seed eagerly only for cabinets used in the last 7 days.
   4. Expire prospects whose `expiresAt` is past: remove their cabinet and
      unset the Clerk metadata.
   - A guard refuses to run unless both `isDemo()` and the demo DB project
     ref check pass.
4. **"Resetează acum"** button in the Demo tab: rebuilds only this cabinet,
   for a clean start before a meeting.

### Step 6: The CNAS simulator (built in)

1. Move the fake rules from `services/cnas-mock/server.ts` into
   `src/lib/cnas/simulator.ts`:
   - even CNP ending: insured; odd: not insured; ending 0: SOAP fault;
   - series `CJCAS`: referral found.
   It returns the same SOAP strings as CNAS, built from the same XSD-valid
   fixtures. `services/cnas-mock` then imports it, so there is one source of
   truth.
2. In `calls.ts`, `startCall()` checks `isDemo()`:
   - skip the clinic program;
   - after a short realistic delay (0.8–1.5 s), store the simulated response
     through the **same** `recordResponse` parsing path, so the real parsers
     run.
   - The `cnas_submission` row records `environment: "demo"`. This needs the
     environment CHECK extended in a migration.
3. Seed `cnas_details` (CUI `12345678`, CAS `CJ`, environment test) and a
   simulated proven credential for both doctors. The CNAS card then works out
   of the box, and the Setări → CNAS checklist shows green.

### Step 7: The 4 scribe consultations (real AI)

1. **Scripts** in `scripts/demo/consultations/*.md`, written in Romanian
   with doctor and patient lines, 3–5 minutes each. **You review them before
   generation.**
   1. Cardiologie: control hipertensiune cu ajustare de tratament.
   2. Cardiologie: palpitații, ECG, trimitere la Holter.
   3. Medicină de familie: infecție respiratorie, concediu medical.
   4. Medicină de familie: diabet tip 2, analize, rețetă compensată.
   Each script matches a demo patient with an appointment today.
2. **Generator** `scripts/demo/generate-consultations.ts`:
   - ElevenLabs TTS with two voices per file, one line at a time;
   - concatenated with short pauses (ffmpeg concat) into
     `consultatie-1-cardiologie-hta.mp3` and so on;
   - mono, 44.1 kHz, about 3–5 MB each.
   - Store them in the demo bucket under `demo-blueprint/audio/`, and commit
     the scripts but not the mp3 files.
3. **Downloads.** The Organizație → Demo tab gets a "Înregistrări pentru
   scrib" section:
   - for each clip: patient name and doctor, a play preview, **Descarcă**,
     and a **QR code** that opens the file on a phone;
   - instructions: "Deschideți fișa pacientului → Începe consultația → porniți
     înregistrarea de pe telefon lângă microfon → Încheie".
4. **Cost cap.** In demo mode, `startCaptureForContext` counts today's
   `ai_usage` and `voice_usage` for the cabinet. Above `DEMO_AI_DAILY_CAP`,
   for example 15 consultations a day, it returns a clear message. A global
   cap protects the whole demo app.
5. Everything else is unchanged: consent check, chunk upload to
   `visit-recordings` in the demo bucket, transcription, the redaction gate,
   the draft, review and confirm. That is the real "magic moment".

### Step 8: Entry points

1. **Real app.** A "Deschide cabinetul demo" link in the sidebar footer and
   in the Organizație header. It opens `https://demo.neuralmed.ro/dashboard`
   in a new tab; the shared Clerk session signs the user in.
2. **Platform.** "Cabinetul meu demo" in the platform sidebar, for staff.
3. **Prospects.** On the Platform → demo booking (`tier1.demo_bookings`),
   **"Trimite acces demo"**:
   - it creates or invites a Clerk user with `demoProspect` metadata
     (expiring after N days, default 14), and e-mails the invitation;
   - the e-mail is sent by the **real** app, because the demo app has no
     Resend key;
   - the prospect lands directly on the demo.
   - The real app must refuse prospects. In `getPracticeContext` (real mode),
     a user with `demoProspect` and no organization is redirected to the
     demo.

### Step 9: Documentation and the presenter guide

- Add a new Documentație page, "Cabinetul demo": personas, the 50 patients
  with their "story", the 4 recordings, and the CNAS test CNPs.
- Update `docs/demo-script.md` to use the demo cabinet and the role switch.

## Verification

- **Unit tests:**
  - demo mode makes every outbound channel a no-op;
  - the Inngest registry in demo mode holds only the allowed functions;
  - the blueprint generator gives the same result for the same date, and
    valid dates for any "today";
  - the CNAS simulator outputs pass the official XSDs;
  - the cost-cap logic.
- **Isolation tests,** run against the demo schema:
  - **persona matrix:** for each of the 4 personas, check visible screens and
    records, and that forbidden actions are refused;
  - one organization's demo cabinet never sees another's;
  - after a reset, every table is clean and reseeding is idempotent.
- **End-to-end on the demo deployment (manual, Chrome):**
  - open the demo from the real app: banner shown, 50 patients, 10 days of
    appointments starting today;
  - switch to each persona and check the navigation and data change;
  - **CNAS:** "Verifică asigurarea" on even and odd CNPs, and a referral
    lookup;
  - **scribe:** play consultation 1 from a phone and record. Transcript,
    draft, review and confirm all work, and a prescription is created;
  - "Resetează acum", then the cabinet is clean again;
  - the next morning, everything is re-dated and still current.
- **Safety audit:**
  - with demo mode on and a deliberately set fake `TWILIO_ACCOUNT_SID`,
    trigger a booking and a note confirm: no request leaves;
  - the production DB shows no new rows;
  - HQ dashboards are unchanged.
- **Checks:** `npx tsc --noEmit`, lint, unit tests and isolation tests in CI
  for both modes. Run the demo-mode unit tests with `DEMO_MODE=1`.

## Human-only steps

1. Create the Supabase project `neuralmed-demo`, the Vercel project
   `neuralmed-demo` and the Inngest app.
2. Domains: `app.` and `demo.` under one root domain, or a Clerk satellite
   domain.
3. Put the API keys in the demo project: Anthropic, ElevenLabs, the
   redaction token, Clerk.
4. Review and approve the 4 consultation scripts and the 50 patient stories
   (medical plausibility).
5. Set the cost caps.

## Open points to confirm while building

- **The production root domain.** The app currently runs on
  `neuralmed-smoky.vercel.app`, so a custom domain is a prerequisite for a
  shared sign-in.
- **The CNP pattern for fictional patients.** The CNPs must be valid
  checksums but can't belong to real people. Use a reserved county code and
  sequence range, and document it.
- **The prospect invitation e-mail:** wording and sender.

---

## Implementation status (2026-10-20)

All code steps are built and tested on branch `feat/demo-cabinet`. What's
left is the infrastructure, which needs a human (Step 2).

**Built:**

| Step | What | Where |
|---|---|---|
| 1 | `DEMO_MODE`; refuses to start against the production DB; process-wide fetch block (Twilio, Resend, PostHog, Stripe, push); no-op senders; demo job registry; Clerk-mutation guards; demo-only routes blocked | `src/lib/demo/mode.ts`, `instrumentation.ts`, `src/proxy.ts`, `src/inngest/demo-functions.ts` |
| 1 | Scribe in demo transcribes **synchronously**, because the ElevenLabs batch webhook is per workspace and points at production | `src/lib/stt/dispatch.ts` (`demo-sync`) |
| 3 | Cabinet per org / staff / prospect, created and seeded lazily; concurrent first visits wait for one seed | `src/lib/demo/cabinet.ts`, migration `0086_demo_cabinet.sql` |
| 4 | 4 personas; switcher in the MOD DEMO banner and in Organizație → Demo; the demo has its own Organizație page (no real-org edits) | `src/lib/demo/personas.ts`, `src/components/features/demo/*` |
| 5 | Blueprint: 50 documented patients (23 cardiology, 27 family medicine), 10 working days, 2 draft_ready visits, proposals, invoices; seeds in under 1 s | `src/lib/demo/blueprint/*`, `src/lib/demo/seed.ts` |
| 5 | Nightly reset (TRUNCATE, reference data kept, recent cabinets rebuilt) and "Resetează acum" | `src/lib/demo/reset.ts`, `src/inngest/demo-reset.ts` |
| 6 | CNAS simulator shared by the demo and `services/cnas-mock` | `src/lib/cnas/simulator.ts` |
| 7 | 4 consultation scripts; audio generator; download, QR and play in Demo; daily AI cap | `scripts/demo/consultations/*`, `scripts/demo/generate-consultations.ts`, `src/lib/demo/caps.ts` |
| 8 | "Deschide cabinetul demo" (real app), "Cabinetul meu demo" (platform), "Trimite acces demo" (prospects); prospects redirected away from the real app | `src/components/features/demo/OpenDemoLink.tsx`, `src/lib/demo/access.ts`, `src/app/api/platform/open-demo` |
| 9 | Documentație page "Cabinetul demo" | `content/docs/primii-pasi/cabinetul-demo.mdx` |

**Tests:**
- unit: `demo-mode`, `demo-blueprint`, `cnas-simulator`;
- isolation: `demo-seed` (10 tests) and `demo-cabinet` (lifecycle, simulator, reset).

The `demo-cabinet` test TRUNCATEs the test database, so run it only against a
throwaway DB.

**Setting up the demo environment (Step 2, human):**

1. **Supabase project `neuralmed-demo`** (EU):
   - apply all `db/migrations`;
   - load the reference data:
     ```
     SOURCE_DATABASE_URL=<prod admin> TARGET_DATABASE_URL=<demo admin> node --import tsx scripts/demo/load-reference.ts
     ```
2. **Static PDFs:**
   ```
   NEXT_PUBLIC_SUPABASE_URL=<demo> SUPABASE_SECRET_KEY=<demo> node --import tsx scripts/demo/upload-static-files.ts
   ```
3. **Audio:** review the 4 scripts, then:
   ```
   ELEVENLABS_API_KEY=… DEMO_VOICE_DOCTOR=… DEMO_VOICE_PATIENT=… NEXT_PUBLIC_SUPABASE_URL=<demo> SUPABASE_SECRET_KEY=<demo> \
     node --import tsx scripts/demo/generate-consultations.ts --upload
   ```
4. **Vercel project `neuralmed-demo`** (same repo):
   - set `DEMO_MODE=1` and `NEXT_PUBLIC_DEMO_MODE=1`;
   - point the database, storage and audit URLs at the demo project, plus `DATABASE_URL_ADMIN` (needed by the nightly reset);
   - Clerk keys from the same instance;
   - Anthropic, ElevenLabs and the redaction sidecar;
   - `DEMO_AI_DAILY_CAP`;
   - **no** Twilio, Resend, Stripe, VAPID or PostHog keys.
5. **Inngest app `neuralmed-demo`**, pointed at the demo deployment.
6. **Domains:** `app.` and `demo.` under one root domain (shared Clerk session),
   or a Clerk satellite domain.
7. **Real app:** set `NEXT_PUBLIC_DEMO_APP_URL=https://demo.<domain>`.
8. **Migrations:** apply `0086_demo_cabinet.sql` to production too. It is
   harmless there and keeps the schemas identical.

**Deviations from the plan:**
- **More patients:** 50 documented patients (the first 20, then 30 more
  written later), each booked up to 3 times in the window, fill about half
  the calendar. No calendar-only patients.
- **Dates move in whole weeks:** stories are shifted by whole weeks, so
  weekdays stay realistic.
- **Specialty code:** the family-doctor persona uses `medicina_familie`, the
  code the form templates and the slot engine use. The onboarding list uses
  `medicina_de_familie`: a pre-existing inconsistency in the real app, worth
  fixing separately.

**Changes after the first review (2026-10-20):**
- **Same screens as the real app:** no MOD DEMO banner. Organizație and Profil are the real pages: `src/lib/identity-view.ts` serves Clerk in the real app and the demo cabinet / active persona in the demo. The demo never writes to Clerk: name edits go to `practices.name` / `members.display_name`, and the logo, photo, invitations and new organisations show a message instead.
- **Demo page:** a "Demo" menu item (`/demo-cabinet`, demo only) holds the persona switch, the recordings and "Resetează acum".
- **Roles (real app too):** one table, `canOpen` in `src/lib/auth/capabilities.ts`, drives both the menu and the page guards (`requirePage`):

  | Role | Pages |
  |---|---|
  | Administrator + medic | everything |
  | Medic | everything except Organizație |
  | Asistent | Programări, Pacienți, Documentație, Profil |
  | Recepție | Programări, Documentație, Profil |

  Opening another page lands on the member's home: Azi, or Programări for assistants and reception. Only administrators get the cabinet menu in the top bar; everyone else sees the cabinet's name and logo. On the Demo page, the scribe recordings show only for the two doctor personas.
- **Persona roles** come from the member row, so role changes on Organizație → Membri apply when switching.
