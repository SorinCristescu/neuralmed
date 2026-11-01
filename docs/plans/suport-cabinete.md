# Suport: cabinet → platform feedback, with demo support

> Status (2026-11-01): in progress, tickets #223 (parent) and #224–#229.
> Worktree `../neuralmed-suport` (branch `feat/suport`). The migration is
> **0138** (0094 was taken meanwhile; the draft applied to the demo DB on
> 2026-10-21 is gone from it).
>
> **Added on 2026-11-01 (user):**
> - Every sesizare gets a **number**, shown as `S-0042` (a global identity
>   column `number`), used everywhere it is named: the list, the thread, the
>   platform, the e-mails, the GitHub issue.
> - Types: Eroare (`bug`), Îmbunătățire (`improvement`), **Funcționalitate
>   nouă** (`feature`), Întrebare (`question`).
> - In Platformă, a sesizare has a **Creează issue în GitHub** button (#225):
>   it opens an issue in `SorinCristescu/neuralmed` (title `[S-0042] subject`,
>   type, source, description, link to the platform page; no sender e-mail)
>   and stores `github_issue_number` / `github_issue_url` on the sesizare, so
>   it is created once. Needs `GITHUB_ISSUES_TOKEN` (fine-grained, Issues:
>   write) on production.
> - A platform reply names the sesizare's number: in the thread and in the
>   e-mail to the cabinet ("Răspuns la sesizarea S-0042", #227).
> - The platform's reply is **sent by e-mail too, with its text** (#227),
>   replacing the content-free notice of §7: the reply is written by the
>   NeuralMed team, so it carries no patient data. The cabinet's own
>   description is never quoted in the e-mail.


## Context

Cabinet admins have no way to tell the platform team that something is broken
or could be better. The goal is a **Suport** screen inside the cabinet where
the admin sends a *sesizare* (bug, improvement, question), with screenshots,
and follows the conversation. The platform team sees every sesizare in
**Platformă › Suport**: which cabinet, who sent it, when, what type, and
replies in the same thread.

The **demo app** must send sesizări too, and the platform must show clearly
that they come from a demo, not a real cabinet.

**Decisions taken (with the user):**
- Name: **Suport** (menu), each item a **sesizare**. `tier1.feedback` is
  already the day-30/90 survey, so the new tables use `support_*`.
- Real cabinet: **admin only** (`canManage`). Demo: **every visitor**
  (prospect, staff, a real cabinet member trying the demo), whatever persona
  is active, because personas are fictional.
- **Screenshots in v1**: up to 3 PNG/JPEG images, 5 MB each.
- Platform access: **superAdmin + Vânzări** (new cap `support`).

**Facts that shape the design (from investigation):**
- The demo is a **separate Vercel project with its own Supabase DB**
  (`scripts/demo/setup.ts`, `assertDemoDatabase()` in `src/lib/demo/mode.ts`).
  The DB is truncated nightly (`src/lib/demo/reset.ts`). Demo sesizări must
  therefore be **stored in production**, reached by a server-to-server call.
- Both apps share **one Clerk instance**. The demo knows the real visitor
  (`auth().userId`, `publicMetadata.demoAccess = {kind, accessId, expiresAt}`),
  and `accessId` points at prod `tier1.demo_access` (prospect email, practice
  name, contact name).
- The demo has no Resend/VAPID keys, so **all notifications are sent by
  production**.
- tier1 has no RLS. Scoping lives in app code (`db1`, `ctx.practiceId`).
  Migrations are hand-written SQL (`db/migrations/NNNN_*.sql`, next free is
  **0094**), mirrored by hand in `src/lib/db/tier1/schema.ts`.

## Design

### 1. Data (migration `db/migrations/0094_support.sql`, tier1)

`tier1.support_tickets`
- `id`, `source` (`cabinet` | `demo`), `category` (`bug` | `improvement` |
  `question`), `subject` (≤120), `status` (`new` | `in_progress` |
  `resolved` | `closed`, default `new`).
- Sender:
  - `practice_id` (nullable FK `practices`, cascade). Required when
    `source='cabinet'`. For a demo visitor who is a real cabinet member, it
    holds their prod practice, matched by `clerk_org_id`.
  - `member_id` (nullable FK, set null), `clerk_user_id`.
  - `sender_name` and `sender_email`, snapshotted at creation.
- Demo origin:
  - `demo_kind` (`prospect` | `staff` | `org`, NULL for cabinet), and
    `demo_access_id` (FK `demo_access`, set null).
  - CHECK: `source='cabinet'` ⇒ `practice_id NOT NULL AND demo_kind IS NULL`.
- Context:
  - `page_path`: the screen the problem is about. It is pre-filled with the
    last in-app page before opening Suport, and the admin can change it.
  - `user_agent` and `app_version` (`VERCEL_GIT_COMMIT_SHA`).
- Read state: `last_message_at`, `cabinet_read_at`, `platform_read_at`, plus
  `created_at`/`updated_at` with the `tier1.set_updated_at()` trigger.
- Indexes: `(practice_id, last_message_at desc)`,
  `(source, clerk_user_id, last_message_at desc)` and
  `(status, last_message_at desc)`.

`tier1.support_messages`
- `id`, `ticket_id` (cascade), `author` (`cabinet` | `platform`),
  `author_clerk_user_id`, `author_name`, `body` (1–5000), `created_at`.
- The first message is the description.

`tier1.support_attachments`
- `id`, `ticket_id`, `message_id` (cascade), `storage_path`, `mime`,
  `size_bytes`, `created_at`.

The Drizzle mirror goes in `src/lib/db/tier1/schema.ts`. No grants are needed,
because `0001` sets default privileges for `tier1_worker`.

### 2. Core module: `src/features/support/`

Follows the `xxxForContext` pattern (cf. `features/feedback/server/feedback.ts`,
`features/platform/server/demo.ts`).

- `schema.ts` is pure and shared: zod input schemas, category/status enums
  and Romanian labels, limits.
- `server/tickets.ts` (`server-only`, `db1`). Functions take a
  `SupportSender`:
  ```ts
  type SupportSender =
    | { source: "cabinet"; practiceId; memberId; clerkUserId; name; email }
    | { source: "demo"; demoKind; clerkUserId; demoAccessId?; practiceId?; name; email };
  ```
  - Sender side: `createTicket(sender, input)`, `listTicketsFor(sender)`,
    `getThreadFor(sender, id)`, `replyAsSender`, `markReadBySender`,
    `unreadCountFor(sender)`.
  - Scoping: a cabinet sender sees `practice_id = ctx.practiceId AND
    source='cabinet'`. A demo sender sees `source='demo' AND
    clerk_user_id = sender.clerkUserId`.
  - A cabinet-side reply to a `resolved` sesizare reopens it
    (`in_progress`).
- `server/platform.ts` (`server-only`, `db1`, unscoped like
  `features/platform/server/clients.ts`):
  - `listTickets(filters)` joins the practice name and, for demo, `demo_access`
    (practice_name, contact_name, email, expires) and `demo_requests.demo_type`.
  - Also `getTicket(id)`, `replyAsPlatform(staff, id, body, attachments)`,
    `setStatus(id, status)`, `markReadByPlatform(id)`, `platformUnreadCount()`.
  - Test fixtures are filtered out with `realPracticeIdsSql`
    (`src/features/platform/realPractices.ts`). Demo rows are always shown.
- `server/actions.ts` (`"use server"`, cabinet):
  - **Real app:** `getPracticeContext()` + `canManage`. The name comes from
    `members.displayName` and the email from Clerk; then it calls the core.
  - **Demo:** builds a demo sender from the real Clerk user and calls the
    relay client (§4).
  - Actions return `{ok:true…} | {ok:false, message}`.
- `server/platformActions.ts` (`"use server"`): every action calls
  `requirePlatformCap("support")`, then `revalidatePath("/platform/support")`.

### 3. Screenshots

- A private bucket `support-attachments` in prod Supabase Storage, created
  idempotently by `ensureSupportBucket()` (copy `ensureLabDocsBucket` in
  `src/lib/storage/client.ts`).
- **Upload goes direct to storage via signed upload URLs**, for both the
  cabinet and the demo. This also avoids the 4.5 MB function body limit.
  1. `prepareSupportUpload(count, mimes, sizes)` validates the limits (≤3,
     ≤5 MB, png/jpeg). It returns signed upload URLs for
     `pending/{clerkUserId}/{uuid}`.
  2. The browser `PUT`s each file with plain `fetch`, so it works from the
     demo origin without a prod Supabase client.
  3. On submit, the server checks each path's prefix against the sender's
     `clerkUserId`, sniffs magic bytes (pattern in `src/features/lab/sniff.ts`),
     moves the file to `{ticketId}/{uuid}` and inserts the
     `support_attachments` row.
- Viewing uses `createSignedUrl(path, 600)` after the same scoping check.
- **PHI warning** next to the upload field: "Nu includeți date ale
  pacienților în capturi; acoperiți-le înainte de trimitere." Attachments are
  deleted 90 days after a sesizare is closed (nightly Inngest sweep, prod
  only).

### 4. Demo → production relay

- **Prod endpoint** `src/app/api/support/relay/route.ts`:
  - Auth: bearer `SUPPORT_RELAY_SECRET`, fail-closed, `timingSafeEqual`.
    Extract the check from `src/app/api/voice/turn/route.ts` into a shared
    helper (`src/lib/http/bearer.ts`) and reuse it in both places.
  - Returns 404 when `isDemo()`. Also add `/api/support/(.*)` to
    `isDemoBlockedApi` in `src/proxy.ts`.
  - Body: a zod discriminated union of `list | thread | create | reply |
    markRead | prepareUpload | attachmentUrl | unreadCount`, each carrying
    the visitor's `clerkUserId`.
  - **Defence in depth:** prod re-reads the Clerk user (same instance). It
    accepts only superAdmin, or a `demoAccess.kind` of staff/prospect that has
    not expired, or a member of a real org. It derives `demo_kind`,
    `demo_access_id`, name and email itself and never trusts them from the
    body.
- **Demo client** `src/features/support/server/relayClient.ts`:
  - `fetch(`${MAIN_APP_URL}/api/support/relay`)` with the secret.
  - `MAIN_APP_URL` is the server-side copy of the existing
    `NEXT_PUBLIC_MAIN_APP_URL`.
  - `installDemoFetchGuard` does not block this host; verify it.
- The demo `actions.ts` branch calls the client, so cabinet UI components are
  identical in both deployments.

### 5. Cabinet screen (`/support`)

- **Wiring:**
  - `AppPage` gets `"support"`, and `canOpen` returns
    `isDemo() || canManage(c)` (`src/lib/auth/capabilities.ts`).
  - Add it to the `pages` list in `(practice)/layout.tsx`.
  - Add a `NAV` entry "Suport" (lucide `LifeBuoy`) after Organizație in
    `src/components/features/nav/SidebarNav.tsx`.
  - Add the label to `PAGE_LABELS` in `Topbar.tsx`, `"/support(.*)"` to
    `isPracticeRoute` in `src/proxy.ts`, and `support/layout.tsx` with
    `requirePage("support")`.
- `src/app/(practice)/support/page.tsx` lists the cabinet's sesizări:
  - columns: type, subject, status, last activity, and an unread dot;
  - a button **Sesizare nouă**;
  - an empty state.
- `src/app/(practice)/support/[id]/page.tsx` shows the thread (messages,
  images, status) and a reply box.
- Components go in `src/components/features/support/`: `NewTicketDialog`,
  `TicketThread`, `ReplyBox`, `AttachmentPicker`. They use the `nm/*`
  primitives, `notify` toasts, radius 0, DS tokens and formal Romanian.
- `page_path` pre-fill: a tiny client hook keeps the last non-`/support`
  path in `sessionStorage`. The form shows it as an editable "Ecran" field.
- The state is seeded from server props, which is safe per the AGENTS.md
  remount rule. Nothing is added outside `{children}`.
- **Unread badge** on the nav item, for real cabinets only: one indexed tier1
  count in the layout, for admins only. In the demo, the count appears only on
  the Suport page, to avoid a relay call on every navigation.

### 6. Platform screen (`/platform/support`)

- **Wiring:**
  - Cap `support: sa || r === "sales"` in
    `src/lib/auth/platform-capabilities.ts`.
  - A `PLATFORM_NAV` entry "Suport" (`LifeBuoy`) with an unread count, in
    `PlatformSidebarNav.tsx`.
  - The page calls `requirePlatformCap("support")`.
- **List** `SupportTicketsTable.tsx` is modelled on `DemoRequestsTable.tsx`
  (`FilterSearch`/`FilterSelect`, `fold()`, sticky header, `ro-RO` +
  `Europe/Bucharest` dates).
  - Columns: **Sursă**, Cabinet / Prospect, Trimis de (name + email), Tip,
    Subiect, Stare, Primit la, Ultima activitate, and an unread marker.
  - **Demo is unmistakable:** a filled warning-token badge `DEMO` plus the
    kind ("Prospect", "Echipa NeuralMed", "Cabinet real în demo"), and a
    coloured left border on the row. Real cabinets get a neutral `CABINET`
    badge.
  - Filters: Sursă (Toate / Cabinete reale / Demo), Tip, Stare.
- **Detail** `/platform/support/[id]`:
  - The thread, images, reply box and a Stare select.
  - A context panel:
    - for a cabinet: link to `/platform/clients/[practiceId]`, plan, city;
    - for a demo: prospect name, practice name, email, demo type, access
      expiry, and a link to the request in Baze de date › Cereri demo;
    - for both: page path, browser, app version.
  - Opening the detail marks the sesizare read.
- A "Suport" section on `/platform/clients/[practiceId]` lists that
  cabinet's sesizări.

### 7. Notifications (all sent from production)

- **New sesizare or cabinet reply → staff:**
  `notifyPlatformStaff({title:"Suport", body:"Sesizare nouă — <cabinet|Demo: prospect>", url:"/platform/support/<id>"})`
  (`src/features/platform/server/staffNotify.ts`), with `.catch`.
  - An optional e-mail goes to `SUPPORT_ALERT_EMAIL` via `sendViaResend`
    (`src/features/notifications/server/email.ts`).
- **Platform reply → sender:**
  - An e-mail to `sender_email` (fallback: `practices.contactEmail`): "Ați
    primit un răspuns la sesizarea dumneavoastră", with a link to
    `/support/<id>` on the right app (main or demo URL).
  - **No subject or body in the e-mail**, so no PHI can travel by e-mail.
  - Prospects get the same e-mail, since prod has Resend.

## Step-by-step implementation

1. **Migration + schema:** `0094_support.sql` and the Drizzle mirror. Apply it
   to prod and to the demo DB (identical schemas; the demo tables stay empty).
2. **Core (`tickets.ts`, `platform.ts`, `schema.ts`)**, with isolation tests
   first: cabinet A never sees B; a demo sender sees only their own; a
   non-admin is refused; reopen on reply; read/unread counts.
3. **Screenshots:** the bucket, signed upload, path-prefix check, sniff,
   move, signed view URLs. Tests cover a foreign path rejected, a wrong MIME
   rejected, and the limits.
4. **Cabinet screen:** capability, nav, proxy, Topbar label, list, new-sesizare
   dialog, thread, reply, unread badge. Update `PAGES` in
   `tests/unit/capabilities.test.ts`.
5. **Platform screen:** the `support` cap, nav with count, table with demo
   highlighting and filters, detail with context panel, section on the
   client page.
6. **Notifications:** staff push and optional e-mail; reply e-mail to the
   sender. Tests inject the sender, as `platform-w5.test.ts` does.
7. **Demo relay:**
   - the shared bearer helper (and refactor the voice route onto it);
   - the prod route with Clerk re-verification;
   - the demo client;
   - the demo branch in `actions.ts`;
   - the `isDemoBlockedApi` entry.

   Route tests: no or wrong secret → 401; demo mode → 404; unknown or expired
   prospect → refused; a valid prospect gets `demo_kind='prospect'` and
   `demo_access_id` set.
8. **Attachment retention sweep:** a prod Inngest function, nightly; sesizări
   closed for more than 90 days lose their images.
9. **Documentație:**
   - `content/docs/configurare-cabinet/suport.mdx` (admin, `routes:
     ["/support"]`), added to that folder's `meta.json`;
   - `content/docs/platforma/suport.mdx` (platforma);
   - `npm run docs:lint`.
10. **Human steps (wizard skill):**
    - generate `SUPPORT_RELAY_SECRET` and set it on both Vercel projects;
    - set `MAIN_APP_URL` on `neuralmed-demo`;
    - optionally set `SUPPORT_ALERT_EMAIL` on prod;
    - add the new vars to `scripts/demo/setup.ts` and `.env.example`;
    - apply 0094 to both DBs;
    - **confirm how the demo deploys** (from `main` or by CLI from the
      worktree), so the new code reaches it, then redeploy it.

## Verification

- **Checks (CI order):** `npx tsc --noEmit`, `npm run lint`,
  `npm run docs:lint`, `npm test`, `npm run test:isolation`, `npm run build`.
- **Isolation tests:** `tests/isolation/support.test.ts`, plus the relay route
  tests.
- **Manual, real app (Chrome):**
  1. As a cabinet admin, send a bug with a screenshot from the Programări page.
     "Ecran" is pre-filled, and a non-admin does not see Suport.
  2. In Platformă › Suport the row shows `CABINET`, the cabinet name, sender,
     time, type and an unread marker. Reply and set it to "În lucru".
  3. Back in the cabinet, the nav badge shows 1, the thread shows the reply,
     and the reply e-mail has arrived. Reply again; the sesizare reopens if it
     was resolved.
- **Manual, demo:**
  1. Open the demo through a prospect access link and send a suggestion with
     an image.
  2. In prod Platformă › Suport the row carries the `DEMO · Prospect` badge,
     coloured border, and the prospect's name, practice and email.
  3. Reply. The reply shows in the demo's Suport page, and the prospect gets
     the e-mail.
  4. Repeat as staff via the workspace switcher (`DEMO · Echipa NeuralMed`).
  5. After the nightly demo reset, the sesizare is still in prod and still
     visible to the same prospect.
- Also check light/dark themes, a narrow window, keyboard-only use.

## Out of scope / later

- Sesizări from non-admin members of real cabinets.
- A link from the AI assistant ("raportează o problemă") or a global
  "Raportează" button on every screen.
- Assigning sesizări to a staff member, SLAs, internal notes.
- Streaming or realtime updates; the thread refreshes on navigation or focus.
