# Documentație: in-app documentation with Fumadocs

> **Stare (2 noiembrie 2026):** livrat parțial — rămâne: secretele GitHub pentru `docs-drift.yml` (#237); CI-ul e blocat până la plata GitHub.

## Status (2026-10-19)
- **Step 1 — done.** `/documentatie` (practice shell) and `/platform/documentatie`; role-filtered tree, search, TOC, DS-styled MDX components, annotated `<Ecran>`; sidebar links. Cards to sections the reader cannot open are not drawn.
- **Steps 2–3 — done (text).** 96 pages in 13 sections, every app screen covered by a page's `routes`. Authoring rules: `docs/documentatie-ghid-autor.md`.
- **Screenshots — captured (2026-10-21).** 87 shots, light and dark, in `public/docs/img/` (registry `src/lib/docs/shots.generated.ts`). Cabinet shots come from the demo app run locally (demo DB, fictional patients; the persona is picked per shot), platform shots from platform mode on fictional platform data (`scripts/docs/seed-platform.ts`). Extra screen states: `scripts/docs/prepare-cabinet.ts`. Three screens that cannot exist in the demo (external history, the onboarding wizard steps) stay text-only. How to recapture: `docs/documentatie-ghid-autor.md` § Checks; the work log: `docs/plans/documentatie-capturi.md`.
- **Step 4 tooling — done, not yet live.** `docs:lint` (blocking in ci.yml: frontmatter, icons, shots, targets, quoted labels, internal links, data-doc anchors, route coverage), `docs:login`, `docs:capture`, `docs:check`, `docs:update`, `docs:sync`, `.github/workflows/docs-drift.yml` (skips itself until its secrets exist). Since #181 the run captures the demo cabinet on demo.neuralmed.io; `docs:seed` / `seed-demo.ts`, which wrote to production, are gone.
- Deviations: no `fumadocs-ui` at all; the folder audience lives in `meta.json`; dialog screenshots are cropped to the dialog (`clipTo`).

## Context
Cabinet staff have no help inside NeuralMed. Today the only guides are internal markdown files (`docs/app-guide.md`, `docs/customer-journey-en.md`). The user wants a **Documentație** link in the dashboard sidebar. It opens a screen with a tree of links that explains how to set up and operate the app, and later it should document every customer journey.

User decisions:
- It lives **inside the app shell**: the app sidebar and top bar stay, and the docs tree is a second column.
- **Signed-in users only.**
- **Each person sees only their role's sections.**

Stack facts that shape the plan:
- Next 16.2.10, React 19.2.4 and Tailwind v4 all match Fumadocs 16 (fumadocs-core/ui 16.17.x, fumadocs-mdx 15.4.x).
- The app deliberately has **no next-themes**. Its theme is a custom `.dark` store (`src/components/theme-provider.tsx`).
- There is no MDX, no search and no help route yet.
- Auth is Clerk in `src/proxy.ts`. Practice routes are listed in `isPracticeRoute`, and every other route is public.

## Approach
Use Fumadocs **headless only**:
- **fumadocs-mdx**: compiles MDX at build time.
- **fumadocs-core**: the `loader`, the page tree, the TOC and server search.

We use **no `fumadocs-ui`**: no DocsLayout, no RootProvider, no preset CSS, no Fumadocs content components.

The user wants the **NeuralMed design system preserved** in Documentație, as specified in `docs/design.md`:
- Inter headings and Geist Mono body.
- Primary `#4A6AF6`, warm surfaces (`surface-card #F2F0EE`).
- Radius 0, and borders instead of shadows.
- The dark-section palette.

So every visual piece is built from our own components:
- `src/components/nm/*` and `ui/*`
- Tailwind tokens from `globals.css`

That means:
- The docs look exactly like the rest of the app, in light and dark.
- Nothing leaks into the app's styles.
- There's no theme clash: Fumadocs' RootProvider would bring next-themes, which the app removed on purpose.

## Step-by-step implementation

### Step 1: Foundation (one PR, no content yet)
1. **Install** `fumadocs-core` and `fumadocs-mdx` (no fumadocs-ui), plus the dev dependencies `@types/mdx` and `@playwright/test` (the latter only for screenshot capture). Pin exact versions.
2. **Config.** In `next.config.ts`, wrap the existing config with `createMDX()` from `fumadocs-mdx/next`. Spike first: fumadocs-mdx is ESM-only. If the `.ts` config fails to load, rename it to `next.config.mjs`, keeping `outputFileTracingIncludes` and `serverActions`. Run `next build` and the Turbopack dev server to confirm.
3. **Content source.** Create `src/lib/docs/source.ts`:
   - `defineDocs({ dir: "content/docs" })` with the frontmatter schema extended by `audience: z.array(z.enum([...])).default(["all"])`.
   - `loader({ baseUrl: "/documentatie", source, plugins: [lucideIconsPlugin()] })`.
4. **Audience model.** Create `src/lib/docs/audience.ts` (pure and unit-tested):
   - Audiences: `all`, `medic`, `asistent`, `receptie`, `admin`, `platforma`.
   - `audiencesFor(ctx)` maps the existing capabilities (`src/lib/auth/capabilities.ts`: manage, clinical, schedule, isPhysician, plus clinical role) to a set of audiences. An owner-physician gets the union, the same rule as `NavCaps`.
   - `canRead(page, audiences)`.
   - `filterTree(tree, audiences)` walks the Fumadocs page tree. It drops pages the user can't read, then drops empty folders and separators left behind.
   - Folder-level defaults come from each section's `index.mdx` audience, so a whole folder can be gated at once.
5. **Routes, inside the practice shell:**
   - `src/app/(practice)/documentatie/layout.tsx` is a two-column grid: our `DocsTree` on the left, the content in the middle, and the TOC on the right (on xl screens only). On mobile the tree sits in a Sheet behind a "Cuprins" button.
   - `src/app/(practice)/documentatie/[[...slug]]/page.tsx`:
     - Gets the practice context and computes audiences.
     - Calls `source.getPage(slug)`, then `notFound()` when the page is missing or `!canRead`.
     - Renders the title, description and MDX body in a prose container.
     - Includes `generateMetadata`.
   - Platform staff get the same docs under `src/app/(platform)/platform/documentatie/...`, reusing the components with the `platforma` audience plus everything else.
6. **UI components** in `src/components/features/docs/`:
   - `DocsTree.tsx`: a client component taking the filtered tree. Collapsible folders, active link via `usePathname`, NM styling, lucide icons from frontmatter and `meta.json`.
   - `DocsToc.tsx`: uses `fumadocs-core/toc` (`AnchorProvider`, `TOCItem`) for "Pe această pagină".
   - `DocsSearch.tsx`: a search box at the top of the tree. It calls `/api/docs/search?q=` and shows results in an NM popover or command list.
   - `mdx-components.tsx` holds our own DS-styled MDX components. Element mappings:
     - `h1`–`h3` use the DS type scale.
     - Tables and code use the DS border style.
     - `a` uses `next/link`.

     Components:
     - `<Pasi>` / `<Pas>`: numbered steps with square primary-colour step numbers.
     - `<Nota tip="info|atentie|important">`: a bordered callout using the `primary-soft`, `warning` and `error-soft` tokens.
     - `<Taburi>` built on `nm/tabs`, and `<Intrebari>` as an accordion.
     - `<Carduri>` / `<Card>` for section landing pages.
     - `<Buton>Emite document</Buton>`: an inline replica of the app's button style, so the reader recognises what to click.
     - `<Meniu>Organizație › Membri</Meniu>`: a navigation path.
     - `<Rol>Medic</Rol>`: a role badge.
     - **`<Ecran>`**: the annotated screenshot. See "Annotated screenshots" below.
7. **Search API.** `src/app/api/docs/search/route.ts`:
   - Signed-in only.
   - Uses `createSearchAPI` / `createFromSource` from `fumadocs-core/search/server`. Configure the Romanian tokenizer, or `multilingual` with stemming if Romanian isn't supported.
   - **Filters results by `canRead`** for the caller's audiences before returning. Search must never leak a section the tree hides.
8. **Styling.** There is no third-party CSS. A `.nm-docs-prose` block in `globals.css` styles the article body using only the existing tokens:
   - Paragraph rhythm, lists and tables.
   - Code in Geist Mono.
   - A max line length of about 72ch.

   Light and dark both come from `:root` and `.dark`.
9. **Wiring:**
   - `src/proxy.ts`: add `"/documentatie(.*)"` to `isPracticeRoute`.
   - `SidebarNav.tsx`: add a `NAV` item `{ href: "/documentatie", label: "Documentație", icon: BookOpen, show: () => true }` at the bottom, after Organizație.
   - `PlatformSidebarNav.tsx`: same item, pointing to `/platform/documentatie`.
   - `Topbar.tsx`: add `"/documentatie": "Documentație"` to `PAGE_LABELS`.
10. **Seed content.** Write `content/docs/index.mdx` ("Bun venit"), plus one sample page per audience, to prove that filtering works end to end.
11. **Screenshot pipeline.** Build `<Ecran>`, `<Sageata>`, `<Marcaj>`, `<Zona>`, the capture script and the demo seed, all described below. Prove them with one fully annotated page: Programări → Confirmarea unei programări.

### Step 2: Content architecture (the tree)
`content/docs/`. Each folder has a `meta.json` (title, icon, `pages` order) and an `index.mdx` with an `audience`.
```
index.mdx                                  Bun venit — ce este NeuralMed            [all]
primii-pasi/                               Primii pași                              [all]
  autentificare, navigare-in-aplicatie, profilul-meu (temă, notificări, parafă), schimbarea-cabinetului
configurare-cabinet/                       Configurarea cabinetului                 [admin]
  creare-cabinet, asistent-configurare (Date cabinet → Adresă → Echipă → Program și servicii),
  organizatie (date, siglă), membri-si-roluri (invitații, roluri, eliminare),
  program-si-tipuri-de-vizita, cnas-si-semnatura, receptie-ai (număr, redirecționare, voce, prețuri,
  cuvinte de urgență), trimiterea-formularelor, tablete-si-calculatoare, abonament-si-facturare,
  export-si-stergere-date
programari/                                Programări                               [receptie, asistent, medic, admin]
  calendarul (Săptămână/Lună/Agendă, filtru medic), programare-noua, confirmare (alerta 30 min,
  Confirmă), mutare, anulare, neprezentat (automat), statusuri, canale (WhatsApp, telefon, portal)
pacienti/                                  Pacienți și Fișa medicală                [medic, asistent]
  cautare-si-pacient-nou, fisa-medicala, propuneri-de-modificare, analize, documente-pacient,
  consimtaminte, partajare-intre-cabinete
consultatia/                               Consultația                              [medic, asistent*]
  inceperea-consultatiei, chestionar-pre-consultatie, inregistrarea (scrib AI), revizuirea-schitei
  (Confirmă/Editează/Respinge), semnarea-notei [medic], consultatie-manuala, follow-up
documente/                                 Documente medicale                       [medic]
  emite-document, reteta, scrisoare-medicala (Anexa 43), scrisoare-de-trimitere, arhiva-documentelor
formulare/                                 Formulare                                [medic, admin]
  tipuri-de-formulare, din-sablon, constructorul, publicare-si-versiuni, actualizari-din-biblioteca,
  fisa-preconsultatie, consimtaminte, arhivare
asistent-ai/                               Asistentul AI                            [medic, asistent, admin]
  panoul-asistentului, comenzi-vocale, raspunsuri-rostite, actiuni-cu-confirmare, setari
receptie-si-tablete/                       Recepție și tablete                      [receptie, asistent, admin]
  tableta-la-receptie (kiosk), colectare-consimtaminte, sarcinile-zilei (Azi)
comunicare-cu-pacientii/                   Comunicarea cu pacienții                 [all staff]
  whatsapp (remindere, reconfirmare), agentul-telefonic, portalul-pacientului, formulare-trimise-pacientului
rapoarte/                                  Rapoarte                                 [admin, medic]
  rapoarte-si-export
platforma/                                 Administrare platformă                   [platforma]
  azi, clienti, utilizatori, baze-de-date, sabloane (bibliotecă, publicare, modificare impusă),
  campanii, facturare-financiar, rapoarte-setari
intrebari-frecvente/                       Întrebări frecvente                      [all]
```
*An assistant sees the consultation pages but not "semnarea-notei", because assistants cannot sign.

### Step 3: Write the customer journeys (in batches, one PR per section)
Every page follows the same template:
- **Pentru cine**: roles and plan, e.g. "Professional+".
- **Înainte să începeți**: prerequisites.
- **Pași**: a `<Steps>` block using the exact on-screen Romanian labels.
- **Ce se întâmplă după**: statuses, notifications, what the patient sees.
- **Probleme frecvente**: `<Accordion>`.
- **Vezi și**: links to related pages.

Sources:
- `docs/app-guide.md` (the functional guide with labels), `docs/customer-journey-en.md`, `docs/process-flows-en.md`, `docs/runbooks/*` and `docs/testing/manual-test-plan*.md`.
- The live labels in the code.
- The features built this month: confirmation alert, no-show, Scrisoare medicală form, Șabloane.

Batch order, by value:
1. Primii pași
2. Programări
3. Consultația
4. Pacienți
5. Documente
6. Formulare
7. Configurare cabinet
8. Asistent AI / Comunicare
9. Platformă
10. FAQ

Explanations must be **very intuitive**:
- Every step that involves clicking something gets an annotated screenshot.
- Short sentences, and the second-person formal "dumneavoastră".
- Each page starts with one plain sentence that says what the reader will achieve.

## Annotated screenshots (arrows showing where things are and how to do them)
Annotations are drawn **by the docs page over the screenshot**, not baked into the image. This keeps them:
- crisp at any size;
- in the DS colours, in light and dark;
- editable in text;
- automatically repositioned when the UI changes.

**1. `<Ecran>` component** (`src/components/features/docs/Ecran.tsx`):
```mdx
<Ecran id="programari/confirmare" alt="Dialogul unei programări neconfirmate">
  <Sageata tinta="buton-confirma" eticheta="1. Apăsați Confirmă" />
  <Marcaj tinta="banner-alerta" eticheta="Alerta apare cu 30 min înainte" />
  <Zona tinta="lista-statusuri" />
</Ecran>
```
- **The screenshot:**
  - Shown in a DS frame (1px border, no radius).
  - Has a caption, and opens bigger on click.
  - Comes in a light-theme and a dark-theme capture, matching the reader's current theme.
- **The overlay:** a single SVG in percentage coordinates.
  - **Arrows** (`Sageata`): a curved arrow from the label to the target. Numbered when the steps follow an order.
  - **Markers** (`Marcaj`): a primary-colour square with a number, linked to a numbered `<Pas>` in the text.
  - **Highlights** (`Zona`): an outlined rectangle, with the rest of the image dimmed.
- **Target positions** are not hand-typed. `tinta` names a target recorded by the capture script, read from the generated registry `src/lib/docs/shots.generated.ts` (image pixels of the capture).

**2. Capture script** (`scripts/docs/capture.ts`, local only, using Playwright as a dev dependency):
- Takes a list of **shots** in `scripts/docs/shots.ts`. Each shot has an `id`, a route, setup actions (open the dialog, hover, choose a tab), the viewport (1440×900, plus a mobile one where useful), and its **targets**. A target is a name mapped to a selector: a `data-doc="..."` attribute or a text locator.
- Runs against the local dev server with a saved sign-in for a **demo cabinet with demo patients only**. No real patient data ever appears in a screenshot.
- Captures each shot twice, once in light and once in dark (by setting `nm-theme`).
- Writes `public/docs/img/<id>.light.webp`, `<id>.dark.webp`, and `<id>.json` holding each target's bounding box as a percentage of the image.
- `npm run docs:capture [id…]` refreshes the screenshots after UI changes. The arrows follow automatically.

**3. Stable anchors.** Add `data-doc="buton-confirma"`-style attributes to the key elements as each section is written. They don't change behaviour, and text-based locators work as a fallback.

**4. Demo data.** The capture user's demo cabinet (the demo seed plus `scripts/docs/prepare-cabinet.ts`; originally `scripts/docs/seed-demo.ts`, removed in #181) has:
- demo doctors, a receptionist and patients (fictional names);
- appointments in every status;
- a finished visit with a schiță;
- an issued Scrisoare medicală.

This way every screen can be photographed in a realistic state. **The production DB is shared with local**, so the demo cabinet is fully isolated. The script only ever touches rows of that demo practice.

Each content batch in Step 3 ships with its shots and its annotations.

### Step 4: Detect when the app's UI or UX changes, and keep the docs in sync
Goal: when a screen, button, label or flow changes, the pipeline says **which docs pages are now wrong**, refreshes the screenshots, and opens a PR to update the documentation.

**Three checks, from cheapest to heaviest:**

1. **`npm run docs:lint`** (static, seconds, no browser). Runs in the existing `.github/workflows/ci.yml` on every PR, as a blocking gate:
   - All MDX compiles. Every `<Ecran id>` has its images and JSON, and every `tinta` exists in that JSON.
   - Every `<Buton>`/`<Meniu>` label used in the docs still exists as a string in `src/`. A renamed button means the doc is wrong, and the check fails with "pagina X citează «Emite document», care nu mai există în aplicație".
   - Every `data-doc` anchor used by a shot still exists in `src/`.
   - **Route coverage:** each page under `src/app/(practice)` and `(platform)` must be named in some doc's `routes:` frontmatter, or in an explicit ignore list. A new screen with no documentation shows up as a warning.

2. **`npm run docs:check`** (Playwright, about 2–5 min). This is the UI/UX drift detector:
   - It runs every shot in `scripts/docs/shots.ts` against a running app.
   - **Flow check:** the setup actions (open dialog, click Mută, etc.) must still work, and every target must be present and visible. If a flow breaks or an element disappears, that is a **UX change**.
   - **Visual check:** each new capture is compared pixel by pixel with the committed screenshot, using `pixelmatch` with a tolerance (about 0.5% of pixels).
     - Changing regions (dates, clocks, counters) are masked.
     - The clock is frozen (`page.clock.setFixedTime`), animations are off (`reducedMotion`), and the viewport and fonts are fixed, so the diffs are deterministic.
     - A difference over the threshold counts as a **UI change**.
   - **Output** is a `docs-drift-report.html`. For each changed shot it shows before, after and diff side by side, the reason (UI or UX), and **which docs pages use that shot**, mapped from `<Ecran id>`. The exit code is non-zero when drift is found.

3. **`npm run docs:update [id…]`** recaptures the drifted shots and rewrites their images and target JSON. Arrows follow automatically, because positions come from the targets. It then prints the checklist of affected pages for the text review.

**CI/CD workflow:** `.github/workflows/docs-drift.yml`.

Triggers:
- `deployment_status`, for a **successful Vercel Preview deployment** of a PR. Every UI change is checked before it reaches main.
- A **nightly** run against production.
- `workflow_dispatch`, to run it by hand.

Steps:
1. Checkout, Node 24, `npm ci`, and `npx playwright install chromium`.
2. Prepare the capture user's **demo cabinet** on the demo database with `scripts/docs/prepare-cabinet.ts` (refuses production). Replaced `seed-demo.ts` in #181.
3. Sign in the demo users with **Clerk testing tokens** (`@clerk/testing`), so CI doesn't need real passwords or a CAPTCHA.
4. Run `docs:check` against the deployment URL.
5. **On drift:** upload the HTML report as an artifact and run `docs:update`. Then open or update a PR, `docs/drift-<branch>`, containing:
   - the refreshed screenshots;
   - a checklist of the affected docs pages, each with "verificați textul";
   - a comment on the source PR: "Această modificare schimbă N ecrane din Documentație", with a link to the report.
6. Optionally, a Claude Code GitHub Action can then draft the text updates for the affected pages in that PR. The PR is always reviewed by a human before merging.

**Secrets the user adds in GitHub** (I won't handle the values):
- `DOCS_DATABASE_URL`: a DB role limited to the demo practice, if possible.
- `CLERK_SECRET_KEY`: for testing tokens.
- The demo users' emails.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: so the run can open protected previews.

**Package scripts:**
- `docs:capture`
- `docs:lint`
- `docs:check`
- `docs:update`
- `docs:sync` (replaced `docs:seed` in #181)

### Step 5 (optional, later)
- Contextual "?" links from app pages to the matching docs page (e.g. the Emite document dialog → `/documentatie/documente/emite-document`).
- A "Ce e nou" (changelog) page.

## Critical files
- **New:**
  - `content/docs/**`
  - `src/lib/docs/{source,audience}.ts`
  - `src/app/(practice)/documentatie/**`
  - `src/app/(platform)/platform/documentatie/**`
  - `src/app/api/docs/search/route.ts`
  - `src/components/features/docs/*`
  - `tests/unit/docs-audience.test.ts`
  - `scripts/docs/{shots,capture,check,lint,sync}.ts` (`seed-demo.ts` removed in #181)
  - `.github/workflows/docs-drift.yml`
- **Modified:**
  - `.github/workflows/ci.yml` (adds the `docs:lint` step)
  - `next.config.ts` (createMDX)
  - `src/proxy.ts`
  - `src/components/features/nav/SidebarNav.tsx`
  - `src/components/features/platform-nav/PlatformSidebarNav.tsx`
  - `src/components/features/nav/Topbar.tsx`
  - `src/app/globals.css` (fd token mapping, `@source`)
  - `package.json`
- **Reused:**
  - `getPracticeContext` and the capabilities in `src/lib/auth/capabilities.ts`
  - `src/lib/auth/platform-capabilities.ts`
  - The NM components (`src/components/nm/*`, `ui/sheet`, `ui/popover`)
  - The theme `.dark` class

## Verification
- **Drift pipeline:**
  - Rename a button label on a branch: `docs:lint` fails and names the page.
  - Move or restyle the Confirmă button: `docs:check` reports a UI change on `programari/confirmare` and lists the affected page.
  - `docs:update` refreshes the shot, and the arrows follow.
  - On the PR's Vercel preview, the workflow opens the drift PR.
- **Unit:** `tests/unit/docs-ecran.test.ts` checks that annotation coordinates are mapped from the target JSON, and that an unknown `tinta` fails the build with a clear error.
- **Unit:** `tests/unit/docs-audience.test.ts`. `audiencesFor` covers each role combination: receptionist, assistant, physician, admin, owner-physician and platform. `filterTree` hides gated pages and empty folders.
- **Build:** `npx tsc --noEmit`, lint, and `next build`. MDX compiles and `/documentatie` routes are generated.
- **Manual (Chrome, local):**
  - Log in as each role, or switch demo members.
  - Confirm the sidebar shows "Documentație" and the tree shows only that role's sections.
  - Open a gated URL directly and get a 404.
  - Search for a term from a hidden section and get no result.
  - Check dark and light themes, and mobile width (tree in a Sheet).
  - Confirm the rest of the app looks unchanged (no preflight bleed).
- **Deploy:** stage only our files (see memory rule), push, then check `npx vercel ls neuralmed --prod` shows Ready and `/documentatie` loads in production.
