# Publishing the demo app and the 14-day prospect links

> **Stare (2 noiembrie 2026):** livrat — `ad8c84a`, `1911db5`.

> - **Phase A** was already built on `feat/demo-cabinet` (`cabinet-demo.md`),
>   merged into main.
> - **Phase B** (the access links) is new. It replaces that branch's Clerk-invitation
>   path for prospects.
>
> Both deployments run on `*.vercel.app` with the development Clerk instance.
> They share no session, so every entry into the demo (a prospect link, staff, a
> cabinet member) carries a 10-minute Clerk sign-in ticket to `/demo/intra`.

## Phase A: a publishable demo app (done on feat/demo-cabinet)

The outline below is kept for reference. What shipped is in `cabinet-demo.md` and
the code under `src/lib/demo/`.

1. **`DEMO_MODE` and safety rails** (cabinet-demo Step 1):
   - `src/lib/demo/mode.ts` with `isDemo()` and `assertNotDemo()`.
   - A boot guard: it refuses to start if `DEMO_MODE=1` points at the production
     database's project ref.
   - No-op sinks for WhatsApp, e-mail, push, Twilio and PostHog.
   - In demo mode, Inngest registers only the scribe functions and `demo-reset`.
   - Stripe is hidden, and the gates treat the demo practice as premium.
   - A "MOD DEMO" banner.
   - The portal and kiosk are disabled.
2. **Infrastructure (human steps, with a wizard):**
   - a Supabase project `neuralmed-demo` (EU) with all migrations applied;
   - a reference-data loader for `icd10`, `medicines`, `lab_tests` and the
     terminology tables;
   - a Vercel project `neuralmed-demo` from the same repo, with `DEMO_MODE=1` and no
     Twilio, Resend, Stripe or VAPID keys;
   - `NEXT_PUBLIC_DEMO_APP_URL` in the real app, which turns on Demo in the
     superadmin dropdown.
3. **Tenancy** (cabinet-demo Step 3, only the prospect and staff branches):
   - a `demo_owner` column (`staff:<userId>` or `prospect:<accessId>`);
   - `getPracticeContext` in demo mode resolves the user's demo cabinet and creates
     it lazily.
4. **Seed v1:** reuse the existing builders (`seed-patient-record` profiles and
   `seed-appointments`): 6 to 10 patients and 10 days of appointments from today.
   The 20-patient blueprint is v2.
5. **Nightly reset** at 03:00: truncate the practice tables and re-seed lazily. The
   same job expires prospects (Phase B, step 4).

## Phase B: the access links

### How a link works (as built)

- Code: `src/features/demo/access.ts` (pure rules), `src/features/demo/server/access.ts`
  (DB + Clerk), `src/app/(public)/demo/acces/[token]` and `src/app/(public)/demo/intra`.
- Clerk: the user carries `publicMetadata.demoAccess = { kind: "prospect", expiresAt,
  grantedAt, accessId }`, the shape `src/lib/demo/cabinet.ts` reads.

```
Cereri demo → "Trimite acces demo"     (real app, prod DB)
  └─ issueOrResendDemoAccess(requestId)
       • tier1.demo_access: one row per e-mail; token_hash = sha256(token),
         expires_at = now + 14 days, revoked_at, sent_count, last_sent_at
       • e-mail via Resend: https://<app>/demo/acces/<token>

Prospect clicks (any day, any device, as often as needed while valid)
  └─ GET /demo/acces/[token]           (real app)
       • hash → row; not found / expired / revoked → "Accesul a expirat" page
       • find or create the Clerk user for the e-mail, with
         publicMetadata.demoProspect = { accessId, expiresAt }
       • clerk.signInTokens.createSignInToken({ userId, expiresInSeconds: 600 })
       • redirect → <demo>/sign-in?__clerk_ticket=<…>

Demo app /sign-in
  └─ signIn.create({ strategy: "ticket", ticket }) → session → /dashboard
```

- **Why our own token rather than a Clerk invitation:** an invitation can be used
  only once and asks for a password. The prospect would also end up with a
  permanent account. Our link is the same for 14 days, needs no password, and we
  can revoke it.
- The Clerk sign-in ticket is minted at the moment of the click and is valid for
  10 minutes. It is never sent by e-mail.

### Expiry after 14 days, in three layers

1. **The link:** `/demo/acces/<token>` refuses once `expires_at` has passed. The
   page explains what happened and points to the /contact form. A new request is
   subject to the 2-links-per-90-days limit.
2. **The open session:** the demo app's `proxy.ts` reads `demoProspect.expiresAt`
   from the session claims on every request. Once it has passed, it signs the user
   out and shows the "expired" page.
   - Human step: in the Clerk dashboard, add
     `"metadata": "{{user.public_metadata}}"` to the session token.
3. **Cleanup:** a daily Inngest cron in the real app:
   - bans the Clerk user, which revokes every session;
   - marks the row `expired`;
   - deletes the prospect cabinet from the demo DB.

**Manual deactivation:** the existing "Dezactivează linkul de acces" button sets
`revoked_at` and runs the same ban immediately.

### Rules carried over from acces-demo-prospecti.md

- One active access per e-mail.
- A repeated request re-sends the same link, at most once per hour.
- A confirmed online or onsite meeting extends `expires_at` to the meeting day +
  14 days.
- The on-screen message is neutral.
- The Cereri demo table shows "Are acces demo · expiră <data>".

### Sending

The first version is **manual**: a "Trimite acces demo" button in the Cereri demo
modal, next to "Dezactivează". When the automations exist, they call the same
`issueOrResendDemoAccess` function.

## Order and size

| Step | What | Estimate |
|---|---|---|
| A1 | DEMO_MODE and safety rails, with tests | 1–2 days |
| A2 | Infrastructure (human steps + wizard) | half a day of clicking |
| A3–A5 | Tenancy, seed v1, reset | 2–3 days |
| B | Links, e-mail, expiry, deactivation, with tests | 1–2 days |

Phase B can be built and tested before A is live: until then, the link sends the
prospect to a placeholder page.

## Human steps

1. Create the Supabase project `neuralmed-demo` and the Vercel project
   `neuralmed-demo`.
2. Customize the Clerk session token to include `metadata`.
3. Optional, recommended: the `neuralmed.ro` domain.
   - A production Clerk instance does not work on `*.vercel.app`. Until the domain
     exists, both apps stay on the development Clerk instance.
   - The superadmin then signs in to the demo separately; there is no shared
     session.

## Open points

- Production domain: buy or configure `neuralmed.ro` now, or start on `*.vercel.app`?
- Sender and wording for the access e-mail.
