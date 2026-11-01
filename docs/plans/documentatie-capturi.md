# Documentație: capture the 90 planned screenshots

> Status: done (2026-10-21): 87 shots captured, light and dark. All work happened in the worktree
> `../neuralmed-docs` (branch `docs/capturi`), never in the main checkout,
> where another session is working.

## Context

The documentation plan (`docs/plans/documentatie.md`, "Annotated
screenshots") and the author guide (`docs/documentatie-ghid-autor.md`,
"## Screenshots") require an annotated screenshot for every step where the
reader clicks something. The text and the tooling shipped, but **no
screenshot was ever captured**:

- 100 MDX pages, 96 `<Ecran>` usages and 90 shot definitions in
  `scripts/docs/ecrane/*.ts`, **all `planned: true`**;
- `public/docs/img/` is empty, and `src/lib/docs/shots.generated.ts` is `{}`;
- every page shows "Captură de ecran în pregătire".

The plan was blocked on "the demo cabinet existing". It exists now as the
separate demo app (its own DB, 50 fictional patients, visits, documents,
invoices, 4 personas).

Goal: capture all 90 shots (light + dark) with the existing pipeline, section
by section, with arrows and markers landing on the right elements. The user
reviews each section.

**Decisions taken (with the user):**

- **Cabinet shots (77) come from the demo app, run locally** against the demo
  DB. Production data is never in reach. The docs persona maps to a demo
  persona per shot.
- **Platform shots (13) use fictional platform data**: a dedicated seed of
  fake clients, prospects, staff and billing, so no real business data appears.
- **Review per section**, starting with Programări as the pilot.

## What exists, to reuse (no rewrite)

| Piece | File |
|---|---|
| Capture engine (Playwright, 1440×900 @2x, light/dark via `nm-theme`, WebP, target boxes) | `scripts/docs/engine.ts` |
| Commands | `docs:login`, `docs:capture`, `docs:check`, `docs:update`, `docs:lint` (`package.json`) |
| Shot definitions (`ShotDef`: persona, route, setup, targets, clipTo, mask, note) | `scripts/docs/ecrane/*.ts`, `types.ts`, `shots.ts` |
| Rendering (`<Ecran>`, `<Sageata>`, `<Marcaj>`, `<Zona>`, placeholder) | `src/components/features/docs/Ecran.tsx`, `src/lib/docs/annotations.ts` |
| Demo data (50 patients, 10 working days, draft_ready visits, documents, invoices) | `src/lib/demo/seed.ts`, `src/lib/demo/blueprint/*` |
| Personas and the `nm_demo_persona` cookie (owner, doctor, assistant, reception) | `src/lib/demo/personas.ts` |
| Demo DB guard (`assertDemoDatabase`), demo/prod Supabase refs | `src/lib/demo/mode.ts`, `scripts/demo/setup.ts` |
| Static checks (targets, labels, anchors, routes) | `scripts/docs/lint.ts` (blocking in `ci.yml`) |

## Design

### 1. Where captures run

- **All work happens in the dedicated worktree** `../neuralmed-docs`, on
  branch `docs/capturi`: code, MDX, images, plan and the dev servers.
  - Its `.env.local` is the demo env, with the demo Supabase and the Clerk
    development keys (`pk_test`), so localhost sign-in works.
  - Its own `node_modules` come from `npm ci` inside the worktree.
  - Its own `.auth/docs/` sessions and `.next/` keep it from touching other
    checkouts.
  - The main checkout `../neuralmed` is never edited, staged or committed,
    because another session works there.
  - The existing `../neuralmed-demo` worktree has another session's
    uncommitted work, so it is not used.
- **Conflicts with main:** before each section commit, rebase `docs/capturi`
  on the current `main` with `git fetch` + `git rebase main` inside the
  worktree. The branch is merged into `main` only when the user says.
- **No migrations are expected.** Platform fixtures are rows, not schema. If
  one is needed, list existing numbers with `git ls-files db/migrations`, not
  from the filesystem.
- **Cabinet mode:** `DEMO_MODE=1`, `next dev -p 3100`. `assertDemoDatabase()`
  refuses to start against prod.
- **Platform mode:** in the same worktree, a separate phase.
  - Run `DEMO_MODE=0 NEXT_PUBLIC_DEMO_MODE=0 next dev -p 3100` against the
    **demo DB**, so `/platform` is not blocked.
  - Seed fictional platform data first (§4).
  - The demo's nightly reset wipes that data, so it is re-seeded before each
    platform run.

### 2. Engine changes (`scripts/docs/engine.ts`, `ecrane/types.ts`)

- **Personas → demo personas.**
  - Add `asistent` to `Persona`. The docs audiences have it and the
    consultation pages need it.
  - Mapping, set as the `nm_demo_persona` cookie on the browser context per
    shot:
    - `admin` → `owner`
    - `medic` → `doctor` (non-admin, so the sidebar matches a plain doctor)
    - `asistent` → `assistant`
    - `receptie` → `reception`
- **Sessions.** One staff session for every cabinet persona,
  `docs:login demo`: the superAdmin signs in on localhost:3100 and gets a
  personal demo cabinet. A second session, `docs:login platforma`, covers
  platform mode. `login.ts` and the session paths change accordingly.
- **Resilience.** Each shot gets its own try/catch. The registry is written
  after each successful shot, so a guessed selector no longer aborts the run
  or orphans images. The run ends with a summary listing captured shots,
  failed shots and the reason for each failure.
- **Demo-only chrome stays out of the images.**
  - Add `data-doc-hide` to demo-only UI, starting with the "Configurator
    demo" nav item (`src/components/features/nav/SidebarNav.tsx`).
  - The engine's settle CSS hides `[data-doc-hide]`.
  - The pilot shows whatever else needs it.
- **Size budget.** Measure after the pilot; aim for ≤250 KB per WebP. If
  images are over, lower the quality to 80, or use `deviceScaleFactor` 1.5
  for full-window shots. The scale stays 2 for `clipTo` dialogs, where text
  must stay sharp.

### 3. Selectors → `data-doc` anchors

Today only 10 of 290 targets use `data-doc`; the rest are guessed
role/text/CSS selectors. Fix them per section, at capture time:

- Every target used by a `<Sageata>`, `<Marcaj>` or `<Zona>` that is
  `text=`, `:has-text`, `nth=` or ambiguous becomes a `data-doc="<name>"` on
  the element in `src/`. The target becomes `byDoc("<name>")`.
- Unambiguous `role=` selectors stay as they are.
- Anchor names follow the existing style (`buton-confirma`,
  `dialog-programare`). The same anchors will later serve the assistant's
  live Spotlight (`docs/plans/asistent-ghid-si-navigare.md`), and
  `docs:lint` rule 3 already guards them.

### 4. Data each shot needs

- **Cabinet:** each shot's `note` states the screen state it needs. Per
  section, check that the demo blueprint produces it, e.g. an unconfirmed
  appointment soon, a draft_ready visit, an issued Scrisoare medicală, a
  pending form, a CNAS state.
  - Where a state is missing, extend `src/lib/demo/blueprint/*` and bump
    `DEMO_SEED_VERSION`.
  - The deployed demo gains the same states after its next deploy, which
    also helps prospects.
- **Platform:** a new script `scripts/docs/seed-platform.ts` writes
  fictional data into the demo DB only.
  - It refuses unless every DB URL contains the demo Supabase ref (reuse
    `DEMO_REF`, exported from `scripts/demo/setup.ts`).
  - Data:
    - fake client practices whose `clerk_org_id` matches `realPracticeSql`'s
      pattern, so they count as real clients;
    - members, plans and billing events;
    - demo requests and accesses;
    - campaign targets and newsletters;
    - platform staff;
    - whatever else the 13 platform shots' notes require.
  - Everything is named clearly as fictional (`Cabinet Exemplu …`,
    `@example.com`).
  - Pages that read Clerk or Stripe are checked individually during that
    section.

### 5. Per-section loop (12 rounds)

Order: **programari** (pilot, 6 shots, anchors already exist) → pacienti (10)
→ consultatia (9) → documente (6) → formulare (9) → primii-pasi (9) →
configurare-cabinet (15) → receptie-si-tablete (4) →
comunicare-cu-pacientii (3) → asistent-ai (3) → rapoarte (3) →
platforma (13).

For each section:

1. Read the section's pages and shot definitions, then check the data each
   shot needs (§4) and add any missing state.
2. Add `data-doc` anchors and switch fragile targets (§3).
3. `npm run docs:capture <ids…>`. Fix setups that fail and recapture.
4. Remove `planned: true` from the captured definitions.
5. Self-check in Chrome on `/documentatie/<section>/…`, light and dark:
   - the image is in the right state, and no demo-only UI shows;
   - each arrow, marker and zone sits on its element;
   - the labels are readable, and the click-to-enlarge view works;
   - the text still matches the image. Fix the MDX where the UI differs.
6. Run `npm run docs:lint`, `npx tsc --noEmit`, `npm run lint`, `npm test`.
7. **User review:** a Lavish page showing every captured page of the section
   (light/dark), for annotations. Apply the feedback.
8. Commit the section on `docs/capturi` inside the worktree, staging only
   its own files. Merge to `main` only when the user says (pushing main
   deploys prod).

### 6. Docs about the docs (after the pilot)

- **`docs/plans/documentatie.md`:**
  - update the status block;
  - in "Annotated screenshots": the source is now the demo app; target boxes
    live in `shots.generated.ts`, not `<id>.json`; there are 5 personas;
  - in "Demo data": the demo blueprint replaces `docs:seed` on the shared
    prod DB.
- **`docs/documentatie-ghid-autor.md`:** the new capture order
  (`docs:dev` / `docs:login demo` / `docs:capture`), personas, `data-doc-hide`
  and the platform seed.
- **`PRODUCT.md`:** drop "screenshots pending".
- `scripts/docs/seed-demo.ts`, which writes to the shared production DB, is
  removed from the capture flow and deleted at the end, with the user's OK.
  Done in #181.

### 7. Later (not in this plan's rounds)

- Turn on `docs-drift.yml` against the deployed demo. That needs a CI staff
  user with `demoAccess.kind = "staff"`, the persona cookie, and secrets. It
  becomes a follow-up once all sections are captured.
- A mobile viewport and the `<Pasi ecran>` / `<Pas tinta>` tour syntax stay
  out of scope.

## Verification

- **Per section:** `docs:lint` reports 0 errors and the section's shots no
  longer count as "planificate". The Chrome self-check passes in both
  themes. The user approves the Lavish review.
- **Pipeline:**
  - a deliberately broken selector fails only its own shot;
  - the run summary names it;
  - the registry keeps the other shots.
- **Safety:**
  - the cabinet-mode server refuses to start against prod (`assertDemoDatabase`);
  - `seed-platform.ts` refuses a non-demo DB URL;
  - images show only fictional names (`Maria Exemplu…`, `Cabinet Exemplu…`).
- **Drift:** `npm run docs:check <section ids>` passes right after capture:
  no UX or UI drift.
- **End:**
  - `docs:lint` reports "0 capturi planificate";
  - `npm run build` passes;
  - `public/docs/img/` holds 90 × 2 WebP files within the size budget.

## Human steps

- Create the worktree's `.env.local` from the `neuralmed-demo` Vercel env
  (`vercel env pull` for that project), or copy it from
  `../neuralmed-demo/.env.local`.
- `npm run docs:login demo` and `npm run docs:login platforma`: sign in once
  in the visible browser as superAdmin.
- Review each section's Lavish page.
