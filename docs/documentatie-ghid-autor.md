# Writing Documentație pages

How to write and maintain the in-app docs (`/documentatie`). Plan and
architecture: `docs/plans/documentatie.md`.

## Where things live
- Pages: `content/docs/<section>/<page>.mdx`. Folder order and title:
  `content/docs/<section>/meta.json`.
- Screenshots: definitions in `scripts/docs/ecrane/<section>.ts` (joined in
  `scripts/docs/shots.ts`); images, once captured, in `public/docs/img/`.
- MDX components: `src/components/features/docs/mdx-components.tsx`.

## meta.json
```json
{
  "title": "Programări",
  "icon": "CalendarClock",
  "audience": ["receptie", "asistent", "medic", "admin"],
  "pages": ["calendarul", "programare-noua", "confirmare"]
}
```
- `icon`: a lucide icon name (PascalCase).
- `audience`: who sees the whole folder. Values: `all`, `medic`, `asistent`,
  `receptie`, `admin`, `platforma`. A page can narrow it with its own
  `audience`.
- `pages`: the order. **Do not list `index`** — the folder's `index.mdx` is
  the folder link itself. A page not listed is hidden.

## Page frontmatter
```yaml
---
title: Confirmarea unei programări
description: Ce faceți când o programare neconfirmată începe în curând.
routes: ["/appointments"]       # app screens this page documents (route coverage)
audience: [medic]                # optional, narrows the folder's audience
---
```
`routes` uses the app paths: `/patients/[id]`, `/visits/[id]`,
`/platform/templates/[id]`; a trailing `/*` covers everything below. **Quote
every route** (`["/visits/[id]"]`): unquoted brackets break the YAML.

## Page template
Every journey page, in this order:
1. One plain sentence: what the reader will achieve.
2. `## Pentru cine` — roles (`<Rol>Medic</Rol>`) and plan when relevant
   ("Professional sau Premium").
3. `## Înainte să începeți` — prerequisites (only when there are some).
4. `## Pași` — `<Pasi>` with one `<Pas titlu="…">` per action, then the
   annotated screenshot(s).
5. `## Ce se întâmplă după` — statuses, notifications, what the patient sees.
6. `## Probleme frecvente` — `<Intrebari>` with `<Intrebare intrebare="…">`.
7. `## Vezi și` — links to related pages (`/documentatie/...`).

A section's `index.mdx` is an overview: what the section covers, and
`<Carduri>`/`<Card>` to its pages.

## Language
- Romanian, formal second person ("apăsați", "dumneavoastră").
- Short sentences. One action per step. No jargon (no "tier", "RLS",
  "server action"); say what the user sees.
- Use the exact on-screen label for anything clicked: `<Buton>Confirmă</Buton>`
  (secondary/outline buttons: `<Buton secundar>…</Buton>`), menu paths with
  `<Meniu>Organizație › Membri</Meniu>`. **`docs:lint` fails if a quoted label
  does not exist in `src/`** — copy labels from the code, with diacritics.
- Bold for statuses (**Confirmat**) and field names.
- Never describe something the app does not do. When unsure, read the code.

## Components
| Component | Use |
|---|---|
| `<Pasi>` / `<Pas titlu="…">…</Pas>` | numbered steps |
| `<Nota tip="info\|atentie\|important" titlu?>` | callouts |
| `<Buton>` / `<Buton secundar>` | an on-screen button label |
| `<Meniu>A › B</Meniu>` | a navigation path (each part is lint-checked) |
| `<Rol>Medic</Rol>` | a role badge |
| `<Carduri>` + `<Card titlu href>` | link cards on overview pages |
| `<Taburi items={["A","B"]}>` + `<Tab value="A">` | per-case variants |
| `<Intrebari>` + `<Intrebare intrebare="…">` | FAQ / troubleshooting |
| `<Ecran id alt legenda?>` | annotated screenshot (below) |

## Screenshots
Every step where the reader clicks something gets an `<Ecran>`:
```mdx
<Ecran id="programari/confirmare" alt="Dialogul unei programări neconfirmate">
  <Marcaj tinta="banner-alerta" nr={1} eticheta="Alerta: programarea începe în curând." />
  <Sageata tinta="buton-confirma" eticheta="Apăsați Confirmă" pozitie="sus" />
  <Zona tinta="dialog" />
</Ecran>
```
- `Marcaj`: numbered square, its `eticheta` is listed under the image. Number
  them to match the `<Pas>` numbers when they correspond.
- `Sageata`: arrow + label pointing at the target; `pozitie` = `sus`, `jos`,
  `stanga`, `dreapta` (default: away from the nearest edge).
- `Zona`: highlights a region and dims the rest.

Each `id` must be defined in `scripts/docs/ecrane/<section>.ts`:
```ts
{
  id: "programari/confirmare",       // "<section>/<what>"
  persona: "receptie",               // medic | asistent | receptie | admin | platforma
  route: "/appointments",
  planned: true,                     // until first captured
  note: "Dialogul unei programări Programat care începe în ~20 min.",
  setup: async (page) => { /* open the dialog, pick the tab… */ },
  clipTo: "role=dialog",             // optional: crop to an element
  targets: {
    "buton-confirma": 'role=button[name="Confirmă"]',
    "banner-alerta": "data-doc:banner-alerta",
  },
}
```
- Targets: prefer `data-doc:<name>` for an element carrying
  `data-doc="<name>"` (add the attribute in the component; it is stable and
  also lint-checked). Otherwise a Playwright selector (`role=button[name="…"]`,
  CSS). Quoted role names match the whole accessible name, not a part of it.
- Open a named demo patient (the search box), never "the first row": the
  state you document must exist on that patient.
- Every `tinta` used in MDX must be a key of `targets` (lint-checked).
- Only fictional data. Cabinet shots run in the demo app: `persona` picks the
  demo person (medic → Dr. Ioana Marin, admin → Dr. Ana Pop, asistent →
  Elena Dobre, receptie → Maria Ilie). `platforma` shots run in platform mode
  on fictional platform data (`scripts/docs/seed-platform.ts`).
- Setups only open and fill: they never submit, delete or cancel. A shot that
  must change data (confirming a note, starting a recording) says so in its
  `note` and is captured last; the capture cabinet is reset afterwards.
- Demo-only or environment-only elements carry `data-doc-hide` and never
  appear in a picture. The floating AI assistant button is hidden unless the
  shot sets `showAssistant: true`.
- Until captured, the page shows a placeholder listing the markers and arrows,
  so the text must make sense without the image.

## Checks
- `npm run docs:lint` — static: shots, targets, quoted labels, data-doc
  anchors, route coverage. Blocking in CI.
- `npm run docs:capture [id…]` — capture. One-time setup and order:
  1. Run the demo app locally: a worktree whose `.env.local` is the
     `neuralmed-demo` env (demo Supabase, Clerk development keys), then
     `npm run docs:dev` (port 3100).
  2. `npm run docs:auth demo`: signs in the capture user
     (`documentatie+clerk_test@example.com`, demo staff access) and seeds its
     demo cabinet. Development Clerk instance only.
  3. `node --env-file-if-exists=.env.local --import tsx scripts/docs/prepare-cabinet.ts`:
     the extra states some shots need (`--retire` first for a fresh cabinet).
  4. `npm run docs:capture <ids…>` (one broken shot no longer stops the run;
     `DOCS_DRY_DIR=<dir>` writes trial images there and leaves the registry
     alone).
  5. Platform shots: `node --env-file-if-exists=.env.local --import tsx scripts/docs/seed-platform.ts`,
     `DOCS_CAPTURE_USER_ID=<capture user id> npm run docs:dev:platform`
     (port 3200), `DOCS_APP_URL=http://localhost:3200 npm run docs:auth platforma`,
     then `DOCS_APP_URL=http://localhost:3200 npm run docs:capture <platforma ids…>`.
- `npm run docs:check` — replays every captured screen, reports UI/UX drift.
- `npm run docs:update` — recaptures what drifted and lists the pages to
  re-read.
- `npm run docs:sync` — both in one run against the deployed demo cabinet
  (`DOCS_APP_URL`, default https://demo.neuralmed.io; sign in first with
  `DOCS_APP_URL=https://demo.neuralmed.io npm run docs:auth demo`). Checks
  every shot whose session is signed in, recaptures the drift, runs
  docs:lint, and writes `docs-drift-report/summary.md`: the changed screens,
  the pages to re-read, the broken flows. The nightly `docs-drift.yml` runs it
  and opens a PR with the new screenshots. Exit 1 means screens changed.
