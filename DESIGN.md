---
version: 1.0
name: NeuralMed
description: Light, technical, editorial design system for a Romanian medical-practice AI platform — a precision instrument, not a consumer app. Flat (radius 0), borders over shadows, indigo accent, Inter headings over Geist Mono body, full dark theme.
source: src/app/globals.css
updated: 2026-10-19
portal-updated: 2026-10-27  # § 14 patient portal adaptation, source src/app/(public)/prototype/portal/_proto/portal.css
colors:
  primary: "#4A6AF6"
  primary-strong: "#3D55D8"
  primary-pressed: "#3448B8"
  primary-soft: "#E9EDFE"
  on-primary: "#FFFFFF"
  background: "#FFFFFF"
  foreground: "#000000"
  card: "#FFFFFF"
  surface-card: "#F2F0EE"
  surface-deep: "#DEDCDA"
  ink: "#202020"
  ink-deep: "#141414"
  muted-foreground: "#616060"
  faint: "#9E9E9E"
  border: "#202020"
  border-muted: "#D8D5D0"
  focus: "#005FCC"
  success: "#0DC0AF"
  success-soft: "#E2F8F5"
  warning: "#D98A00"
  warning-soft: "#FBEFD2"
  destructive: "#E65800"
  danger-strong: "#C94D00"
  danger-soft: "#FDE6DC"
  alert-orange: "#F97316"
  alert-red: "#DC2626"
  sidebar: "#F2F0EE"
  sidebar-accent: "#E9EDFE"
  sidebar-accent-foreground: "#3D55D8"
  chart-1: "#4A6AF6"
  chart-2: "#0DC0AF"
  chart-3: "#616060"
  chart-4: "#9E9E9E"
  chart-5: "#202020"
  portal-ground: "#F2F0EE"
  portal-bar: "color-mix(in oklab, #FFFFFF 80%, transparent)"
  portal-tile: "#F2F0EE"
  portal-press: "#EBE8E4"
  fam-rose: "#B8325E"
  fam-sky: "#0B6A9E"
  fam-olive: "#4F6A1A"
  fam-plum: "#7D3FAE"
  fam-rose-ink: "#B8325E"
  fam-sky-ink: "#0B6A9E"
  fam-olive-ink: "#4F6A1A"
  fam-plum-ink: "#7D3FAE"
  fam-rose-soft: "#FBE9EF"
  fam-sky-soft: "#E4F2FA"
  fam-olive-soft: "#EEF3E2"
  fam-plum-soft: "#F3EAFA"
colors-dark:
  primary: "#4A6AF6"
  primary-soft: "#1C2650"
  background: "#141414"
  foreground: "#FFFFFF"
  card: "#202020"
  surface-card: "#202020"
  surface-deep: "#3D3B3B"
  muted-foreground: "#9E9E9E"
  faint: "#9E9E9E"
  border: "#3D3B3B"
  border-muted: "#2F2D2D"
  accent: "#3D3B3B"
  success-soft: "#0D2F2B"
  warning-soft: "#33280A"
  danger-soft: "#3A1E10"
  alert-orange: "#FB923C"
  alert-red: "#F87171"
  sidebar: "#202020"
  sidebar-accent: "#1C2650"
  sidebar-accent-foreground: "#E9EDFE"
  chart-3: "#9E9E9E"
  chart-4: "#616060"
  chart-5: "#DEDCDA"
  portal-ground: "#141414"
  portal-bar: "color-mix(in oklab, #202020 82%, transparent)"
  portal-tile: "#2C2A2A"
  portal-press: "#2C2A2A"
  fam-rose-ink: "#F08AAB"
  fam-sky-ink: "#7CC4EC"
  fam-olive-ink: "#B3D27A"
  fam-plum-ink: "#C9A0EC"
  fam-rose-soft: "#3A1A26"
  fam-sky-soft: "#10293A"
  fam-olive-soft: "#222C12"
  fam-plum-soft: "#2C1A3A"
typography:
  page-title:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.025em
  dialog-title:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: 600
    letterSpacing: -0.025em
  card-title:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: 600
  docs-h2:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: 700
    letterSpacing: -0.02em
  body:
    fontFamily: Geist Mono
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  docs-body:
    fontFamily: Geist Mono
    fontSize: 15px
    lineHeight: 1.7
  label:
    fontFamily: Geist Mono
    fontSize: 12px
    fontWeight: 500
    letterSpacing: 0.04em
    textTransform: uppercase
  button:
    fontFamily: Geist Mono
    fontSize: 14px
    fontWeight: 500
    letterSpacing: 0.04em
    textTransform: uppercase
  eyebrow:
    fontFamily: Geist Mono
    fontSize: 11px
    fontWeight: 400
    letterSpacing: 0.04em
    textTransform: uppercase
  display-marketing:
    fontFamily: Inter
    fontSize: 64px
    fontWeight: 700
    lineHeight: 1.0
    letterSpacing: -0.03em
  portal-large-title:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: -0.025em
  portal-person-title:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: -0.025em
  portal-nav-title:
    fontFamily: Inter
    fontSize: 15px
    fontWeight: 600
  portal-tab-label:
    fontFamily: Geist Mono
    fontSize: 10px
    fontWeight: 400
    letterSpacing: 0.01em
  portal-badge:
    fontFamily: Geist Mono
    fontSize: 10px
    fontWeight: 400
    letterSpacing: 0.04em
    textTransform: uppercase
rounded:
  none: 0px
  full: 9999px
  portal-card: 16px
  portal-ctl: 12px
  portal-seg: 10px
  portal-sheet: 22px
  portal-chip: 999px
  portal-badge: 6px
spacing:
  unit: 4px
  page-padding: 32px
  card-padding: 24px
  dialog-padding: 24px
  dialog-gap: 20px
  field-gap: 8px
  section-gap: 24px
  phone-gutter: 16px
  sidebar-width: 200px
  topbar-height: 56px
  portal-nav-bar-height: 44px
  portal-tab-bar-min-height: 52px
  portal-row-min-height: 52px
  portal-touch-target: 44px
  portal-tablet-column: 42rem
motion:
  color-transition: 150ms ease-out
  confirm-pulse: 1.6s ease-in-out infinite
  docs-arrow-swing: 0.8s ease-in-out infinite
  portal-push: 340ms cubic-bezier(0.22, 1, 0.36, 1)
  portal-pop: 300ms cubic-bezier(0.22, 1, 0.36, 1)
  portal-sheet-rise: 420ms cubic-bezier(0.32, 0.72, 0, 1)
  portal-fade: 240ms ease-out
  portal-morph: 380ms cubic-bezier(0.22, 1, 0.36, 1)
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    borderColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    hoverBackgroundColor: "{colors.primary-strong}"
    activeBackgroundColor: "{colors.primary-pressed}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-ghost:
    backgroundColor: "{colors.background}"
    borderColor: "{colors.border}"
    textColor: "{colors.foreground}"
    hoverBackgroundColor: "{colors.primary}"
    hoverTextColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-dark:
    backgroundColor: "{colors.ink}"
    textColor: "#FFFFFF"
    hoverBackgroundColor: "#000000"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
  button-danger:
    backgroundColor: "{colors.destructive}"
    textColor: "#FFFFFF"
    hoverBackgroundColor: "{colors.danger-strong}"
    typography: "{typography.button}"
    rounded: "{rounded.none}"
  button-sm:
    padding: 8px 16px
    fontSize: 12px
  button-bar:
    width: 100%
    padding: 20px 24px
  input:
    backgroundColor: "{colors.card}"
    borderColor: "{colors.border}"
    focusBorderColor: "{colors.primary}"
    errorBorderColor: "{colors.destructive}"
    placeholderColor: "{colors.faint}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: 12px
  field-label:
    typography: "{typography.label}"
    textColor: "{colors.muted-foreground}"
  dialog:
    backgroundColor: "{colors.card}"
    borderColor: "{colors.border}"
    scrim: "rgba(32,32,32,0.4)"
    padding: 24px
    minWidth: 32rem
    maxWidth: 56rem
    rounded: "{rounded.none}"
  card-outline:
    backgroundColor: "{colors.card}"
    borderColor: "{colors.border}"
    padding: 24px
    rounded: "{rounded.none}"
  card-surface:
    backgroundColor: "{colors.surface-card}"
    padding: 24px
  card-dark:
    backgroundColor: "{colors.ink}"
    textColor: "#FFFFFF"
  tabs-trigger:
    typography: "{typography.label}"
    textColor: "{colors.muted-foreground}"
    activeTextColor: "{colors.foreground}"
    activeIndicator: "2px solid {colors.primary}"
  switch:
    height: 34px
    width: 60px
    offColor: "{colors.border-muted}"
    onColor: "{colors.primary}"
    rounded: "{rounded.none}"
  sidebar-nav-item:
    typography: "{typography.label}"
    height: 32px
    hoverBackgroundColor: "{colors.primary}"
    activeBackgroundColor: "{colors.primary}"
    activeTextColor: "#FFFFFF"
  toast-success:
    backgroundColor: "{colors.success-soft}"
    borderColor: "{colors.success}"
  toast-warning:
    backgroundColor: "{colors.warning-soft}"
    borderColor: "{colors.warning}"
  toast-error:
    backgroundColor: "{colors.danger-soft}"
    borderColor: "{colors.destructive}"
  empty-state:
    borderStyle: dashed
    borderColor: "{colors.border-muted}"
    typography: "{typography.label}"
    textColor: "{colors.faint}"
    padding: 32px
  event-booked:
    tint: "{colors.primary}"
  event-confirmed:
    tint: "{colors.success}"
  event-completed:
    tint: "{colors.muted-foreground}"
  event-no-show:
    tint: "{colors.warning}"
  event-confirm-call:
    backgroundColor: "{colors.alert-red}"
    textColor: "#FFFFFF"
    animation: "{motion.confirm-pulse}"
  event-confirm-missed:
    borderColor: "{colors.alert-orange}"
  portal-card:
    backgroundColor: "{colors.card}"
    borderColor: "{colors.border-muted}"
    pressBackgroundColor: "{colors.portal-press}"
    rounded: "{rounded.portal-card}"
    padding: 16px
  portal-folder-tab:
    backgroundColor: "{colors.fam-rose}"
    textColor: "#FFFFFF"
    typography: "{typography.label}"
    rounded: "{rounded.portal-ctl} {rounded.portal-ctl} 0 0"
    padding: 8px 14px 6px
  portal-list-row:
    backgroundColor: "{colors.card}"
    pressBackgroundColor: "{colors.portal-press}"
    height: 52px
    padding: 12px 16px
  portal-segmented:
    backgroundColor: "{colors.surface-deep}"
    selectedBackgroundColor: "{colors.card}"
    typography: "{typography.label}"
    rounded: "{rounded.portal-seg}"
    padding: 2px
  portal-filter-pill:
    selectedBackgroundColor: "{colors.ink}"
    selectedTextColor: "#FFFFFF"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.portal-chip}"
    height: 32px
    padding: 0 12px
  portal-person-chip:
    backgroundColor: "{colors.card}"
    borderColor: "{colors.border-muted}"
    selectedBackgroundColor: "{colors.fam-rose}"
    rounded: "{rounded.portal-chip}"
    height: 36px
  portal-badge:
    typography: "{typography.portal-badge}"
    rounded: "{rounded.portal-badge}"
    padding: 2px 6px
  portal-tab-bar:
    backgroundColor: "{colors.portal-bar}"
    borderColor: "{colors.border-muted}"
    textColor: "{colors.muted-foreground}"
    activeTextColor: "{colors.primary}"
    typography: "{typography.portal-tab-label}"
    height: 52px
  portal-count-badge:
    backgroundColor: "{colors.destructive}"
    textColor: "#FFFFFF"
    typography: "{typography.portal-tab-label}"
    rounded: "{rounded.full}"
    height: 18px
  portal-sheet:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.portal-sheet} {rounded.portal-sheet} 0 0"
    padding: 8px 20px 24px
---

# NeuralMed — Design system

The visual system **as shipped**. The tokens above mirror
`src/app/globals.css`; components cite their files. This file supersedes
`docs/design.md` (the TASK-006 alpha spec). Product, users and voice:
`PRODUCT.md`. When code and this file disagree, fix one of them on purpose —
§ 12 lists the known deviations.

## 1. Overview

A **precision instrument for doctors**, not a consumer app: editorial, calm,
dense where work happens, technical in tone. Light-first (white page, warm
gray panels, near-black ink borders), with a complete dark theme built from
the dark-section palette. One accent — **indigo #4A6AF6** — carries action
and selection; everything else is ink, warm grays and status colours.

Signature traits:
- **Flat.** Radius 0 everywhere (`--radius: 0rem`, so every `rounded-*`
  utility resolves to 0).
- **Borders over shadows.** Structure comes from 1px ink or muted borders.
- **Two typefaces with distinct jobs.** Inter for headings and titles; Geist
  Mono for body, labels, buttons and data. Labels and buttons are mono,
  uppercase, +0.04em.
- **Indigo means "you can act here".** Hover and active states turn
  surfaces indigo with white text rather than tinting them gray.

## 2. Colors

All colours are CSS variables in `src/app/globals.css`: the shadcn semantic
set (`--background`, `--primary`, `--border`…) plus NeuralMed extensions
exposed as Tailwind colours through `@theme inline` (`bg-surface-card`,
`text-faint`, `border-border-muted`, `bg-primary-soft`…). Use the Tailwind
token, never a raw hex, in components.

| Role | Light | Dark | Use |
|---|---|---|---|
| `background` / `foreground` | #FFF / #000 | #141414 / #FFF | Page |
| `card`, `popover` | #FFF | #202020 | Inputs, dialogs, cards |
| `surface-card` (`secondary`, `muted`, `sidebar`) | #F2F0EE | #202020 | Panels, sidebar, table headers, code |
| `surface-deep` | #DEDCDA | #3D3B3B | Pressed ghost, deep panels |
| `border` (`input`) | #202020 | #3D3B3B | Strong structure: inputs, buttons, dialogs |
| `border-muted` | #D8D5D0 | #2F2D2D | Quiet dividers, empty states, tab rails |
| `muted-foreground` | #616060 | #9E9E9E | Secondary text |
| `faint` | #9E9E9E | #9E9E9E | Eyebrows, placeholders, hints |
| `primary` (+ strong / pressed) | #4A6AF6 (#3D55D8 / #3448B8) | same | Action, selection, focus of attention |
| `primary-soft` | #E9EDFE | #1C2650 | Selected rows, active tree item, info callouts |
| `success` / `-soft` | #0DC0AF / #E2F8F5 | — / #0D2F2B | Confirmed, positive |
| `warning` / `-soft` | #D98A00 / #FBEFD2 | — / #33280A | Attention, no-show |
| `destructive` / `danger-strong` / `danger-soft` | #E65800 / #C94D00 / #FDE6DC | — / — / #3A1E10 | Errors, destructive actions |
| `ring` (focus) | #005FCC | #005FCC | Focus outline |
| `alert-orange` / `alert-red` | #F97316 / #DC2626 | #FB923C / #F87171 | Appointment confirmation alert only |

Rules:
- Indigo is theme-invariant; CTAs stay indigo in dark mode.
- Teal is a **status** colour (success, confirmed), not a brand secondary —
  `--secondary` is warm gray.
- Status meaning is never colour-only: pair it with a label or icon.
- Appointment statuses (`src/components/features/schedule/calendar/types.ts`,
  `event-styles.tsx`): Programat = indigo, Confirmat = teal, Finalizat =
  gray, Neprezentat = amber (`warning`); tinted as `border-<c>/40 bg-<c>/10
  text-<c>`; "dot" variants keep neutral chrome and colour only the 8px dot.
- Charts are **indigo monochrome** (`src/components/features/reports/charts/palette.ts`:
  #4A6AF6, #8FA3FA, #3448B8, #C9D3FD, #9E9E9E, #3D55D8), dashed 3/3 grid,
  1.5px strokes, area fills 0.8 → 0.08.
- The marketing site has its own scoped palette (`--lp-*` in
  `src/components/features/landing/landing.css`); don't use it in the app.

## 3. Typography

Fonts load via `next/font` in `src/app/layout.tsx` (Inter → `--font-inter`,
Geist Mono → `--font-geist-mono`, both `latin` + `latin-ext` for Romanian
diacritics). The body is `font-mono`; h1–h4 and card titles are
`font-sans tracking-tight` (`globals.css` base layer).

| Token | Classes | Where |
|---|---|---|
| eyebrow | `font-mono text-[11px] uppercase tracking-[0.04em] text-faint` | Above every page title; section kickers |
| page-title | `font-sans text-2xl font-bold tracking-tight` | One h1 per page |
| dialog-title / card-title | `font-sans text-xl font-semibold tracking-tight` | `nm/dialog.tsx`, `nm/card.tsx` |
| body | `text-sm` (14px) mono; descriptions `text-sm text-muted-foreground` | Default |
| label | `font-mono text-xs font-medium uppercase tracking-[0.04em]` | Field labels, tabs, nav, badges, buttons (sm) |
| button | `font-mono text-sm font-medium uppercase tracking-[0.04em]` | `nm/button.tsx` |
| docs prose | 15px / 1.7, 72ch, Inter headings | `.nm-docs-prose` |
| display (marketing only) | Inter 64–88px / 700 / -0.03em | Landing |

Rules: never set body copy in Inter or headings in mono (except the compact
mono-uppercase h1 used in dense tool pages). Romanian text must render ș ț ă
î â — PDFs register Liberation Sans for this (`src/lib/pdf/fonts.ts`).

## 4. Layout

- **Practice shell** (`src/app/(practice)/layout.tsx`): collapsible left
  sidebar (`SIDEBAR_WIDTH` 12.5rem, icon mode 3rem) + a 56px (`h-14`) top bar
  with the cabinet switcher, breadcrumb and notification bell. The page
  column is viewport-locked and **scrolls internally**; pages keep their own
  sticky headers. Platform shell mirrors it (`src/app/(platform)/layout.tsx`).
- **Page pattern:** `<main className="flex flex-1 flex-col overflow-hidden">`
  → container `max-w-6xl p-8` → `<header className="grid gap-1">` with
  eyebrow, h1, `text-sm text-muted-foreground` description → content.
- **Documentație** adds its own tree column (w-72) beside the app sidebar,
  article max ~72ch, TOC at xl only; below lg the tree folds into a sheet.
- Spacing is Tailwind's 4px scale: page `p-8`, cards/dialogs `p-6`, dialog
  `gap-5`, form fields `grid gap-2`, sections `gap-6`.
- **Phone width:** 16px side gutters, no horizontal scroll (`overflow-x:
  clip` on html/body/main). Dialogs are `sm:w-fit` between 32rem and 56rem,
  max height `100dvh - 2rem`.

## 5. Elevation and depth

Depth comes from **borders and surface steps** (white → surface-card →
surface-deep; dark: #141414 → #202020 → #3D3B3B), not shadows. Overlays use a
scrim (`bg-ink/40`). Allowed exceptions today: the dialog and sheet carry
`shadow-lg`, the switch thumb `shadow-sm`, and the marketing hard offset
shadow `3px 3px 0 var(--primary)` — see § 12.

## 6. Shapes

Square. Every control, card, dialog, toast, badge and tab is radius 0.
`rounded-full` is reserved for **dots, avatars and circular status
indicators** (calendar event dots, notification count, wake indicator).

## 7. Components

Primitives live in `src/components/nm/*` (NeuralMed) and `src/components/ui/*`
(shadcn, restyled by the tokens). Prefer `nm/*`.

- **Button** (`nm/button.tsx`): variants `primary` (indigo → strong on hover →
  pressed), `ghost` (ink border on white; hover turns indigo with white text),
  `dark` (ink), `danger`, `link`; sizes `sm` (`px-4 py-2 text-xs`), `md`
  (`px-5 py-3 text-sm`, default), `bar` (full width, `px-6 py-5`). Focus:
  1px `outline-ring`. Icons `size-4`.
- **Input / Textarea** (`nm/input.tsx`): `border-border bg-card px-3 py-3
  font-mono text-sm tracking-[0.04em]`; focus `border-primary` + 1px ring;
  error `aria-invalid:border-destructive`; disabled `bg-surface-card`.
  `NMField` = label (mono xs uppercase muted) + control + hint/error (mono xs
  uppercase, faint / destructive), `grid gap-2`.
- **Select, Combobox** (`nm/select.tsx`, `nm/combobox.tsx`): trigger like an
  input; content `border bg-card p-1`, highlighted item `bg-surface-card`,
  check icon for the selection; combobox adds a search row. Content width
  follows the trigger.
- **Dialog** (`nm/dialog.tsx`): scrim `bg-ink/40`; content `border
  border-border bg-card p-6 gap-5`, 32–56rem; close X top-right; title Inter
  xl; description mono sm muted; footer right-aligned, the everyday action
  may sit bottom-left (e.g. **Confirmă** in the appointment dialog).
- **Card** (`nm/card.tsx`): `outline` (bg-card, ink border, default),
  `surface` (bg-surface-card), `dark` (bg-ink, white text); header `p-6
  pb-0`, content `p-6 gap-4`.
- **Tabs** (`nm/tabs.tsx`): underline style — list `gap-6 border-b
  border-border-muted`; trigger mono xs uppercase muted; active `border-b-2
  border-primary text-foreground`.
- **Switch** (`nm/switch.tsx`): square; off `bg-border-muted`, on
  `bg-primary`; md 34×60px to align with segmented controls.
- **OTP, Phone input** (`nm/otp.tsx`, `nm/phone-input.tsx`): bordered square
  slots; RO prefix cell, mask „0722 123 456”.
- **Sidebar nav item** (`src/components/features/nav/SidebarNav.tsx`): mono
  xs uppercase; hover and active both `bg-primary text-white`; icons
  `size-4.5`; no soft fill.
- **Toast** (`ui/sonner.tsx`): bottom-center, 4s, close button; mono sm;
  success / warning / error on the soft status colour with a matching border.
- **Empty state:** `border border-dashed border-border-muted p-8 text-center
  font-mono text-xs uppercase tracking-[0.04em] text-faint`.
- **Calendar event** (`calendar/event-styles.tsx`): status tint per § 2.
  Confirmation alert (`calendar/helpers.ts`): an unconfirmed appointment
  within 30 minutes gets `.nm-confirm-call` (solid red, white text, pulsing
  orange ↔ red); once its start has passed, `.nm-confirm-missed` (orange
  border only). Border **width never changes** — only colours.
- **Docs components** (`src/components/features/docs/`): numbered steps
  (`.nm-docs-steps`, square indigo counters on a 1px rail), callouts
  (`Nota`: 4px left border on primary-soft / warning-soft / danger-soft),
  inline button labels (`Buton`), menu paths (`Meniu`), annotated
  screenshots (`Ecran`: 1px frame, SVG arrows and numbered markers in
  indigo, click to enlarge).

## 8. Motion

- Default: `transition-colors duration-150 ease-out` on interactive
  elements; no movement on hover except where noted.
- Signals, not decoration: the confirmation pulse (1.6s), the docs
  neighbour-link arrow swing (±6px, 0.8s while hovered/focused), the
  notification bell swing (first 15% of a 6s cycle), the push-to-talk VU
  meter.
- Entrances: dialogs fade + zoom 95 → 100; sheets slide.
- `prefers-reduced-motion: reduce` must stop every looping animation (the
  pulse and arrows already do; see § 12).

## 9. Iconography

lucide-react throughout; `size-4` default, `size-3.5`/`size-3` in dense rows,
`size-4.5` in the sidebar; colour is `currentColor`. Channel icons:
WhatsApp `MessageCircle`, phone `Phone`, portal `Globe`, reception
`ClipboardPen`. Docs tree icons are referenced by current lucide names (the
legacy aliases like `BarChart3` don't resolve — `docs:lint` checks).

## 10. Theming

Class-based, **no next-themes** (`src/components/theme-provider.tsx`): the
`.dark` class on `<html>`, stored in `localStorage["nm-theme"]`, applied
before paint by `theme-script.tsx`; light is the default and system
preference is ignored by design. Each theme sets `color-scheme` so native
date/time pickers and scrollbars follow it. Every new colour needs a light and
a `.dark` value; test both.

## 11. Accessibility and content

- Focus is always visible: 1px `#005FCC` outline (`outline-ring`).
- Hit targets ≥ 32px in dense UI, 44px on touch surfaces (kiosk, portal).
- Contrast: body text on white and on `surface-card` meets WCAG AA; never
  put `faint` on `surface-deep`.
- Dialogs trap focus (Radix); icon-only buttons carry `aria-label`; live
  status uses `role="status"`.
- `lang="ro"`; copy rules (formal address, exact labels, no jargon) are in
  `PRODUCT.md` § 10.

### Do
- Use `nm/*` primitives and Tailwind tokens; add a token before a hex.
- Keep one indigo action per region; secondary actions are ghost.
- Pair status colour with text.
- Keep borders 1px; change colour, not width, to signal state.

### Don't
- No rounded corners, gradients or glassmorphism in the app.
- No new shadows; no blur behind overlays.
- No emoji in UI copy.
- No Inter body text, no mixed-case button labels.
- No colour that exists only in one theme.

## 12. Known deviations (fix deliberately, don't copy)

| Deviation | Where | Intended |
|---|---|---|
| Disabled = `opacity-50` | `nm/button.tsx`, `nm/select.tsx`, `nm/tabs.tsx` | Old spec: surface-deep fill + faint text, no opacity — decide and align |
| `shadow-lg` on dialog and sheet; `shadow-sm` on switch thumb | `nm/dialog.tsx`, `ui/sheet.tsx`, `nm/switch.tsx` | Borders only |
| Stock shadcn dialog with `bg-black/10 backdrop-blur-xs`, `sm:max-w-sm`, muted footer | `ui/dialog.tsx` | Use `nm/dialog` scrim and sizing |
| Stock badge (not mono/uppercase) and table (`h-10 px-2 font-medium`) | `ui/badge.tsx`, `ui/table.tsx` | Label typography; mono uppercase table headers like docs tables |
| `rounded-full` / `rounded-[28px]` beyond dots and avatars | calendar views, `NotificationBell`, `AssistantWake`, `CnasPatientCard`, marketing | Square, except dots/avatars |
| `vu` and `bell-swing` animations not stopped under reduced motion | `src/app/globals.css` | Guard every loop |
| Second h1 style (mono sm uppercase) on 13 pages | various tool pages | One page-title style, eyebrow for the mono line |
| HITL colours (confirm #E65800, escalate #8A6100, trigger #4A6AF6, auto #616060, setup #7C58E8) defined in the old spec, absent from code | `docs/design/neuralmed/DECISIONS.md` | Add as tokens when the HITL markers are built |
| Hand-written `#3D3B3B` instead of a token | various | Use `surface-deep` / dark `border` |
| `--chart-*` vars mostly unused (charts use `palette.ts`) | reports | One source of chart colours |

## 13. References

- Tokens: `src/app/globals.css`. Fonts: `src/app/layout.tsx`. Theme:
  `src/components/theme-provider.tsx`, `src/components/theme-script.tsx`.
- Primitives: `src/components/nm/*`, `src/components/ui/*`.
- Historical spec and kit: `docs/design.md` (pointer), `docs/design.html`,
  `docs/NeuralMed-Design-System/` (tokens, guidelines, components, UI kits),
  `docs/design/neuralmed/DECISIONS.md` (HITL, motion rationale, "Meddo").
- Marketing palette: `src/components/features/landing/landing.css`.

## 14. Patient portal (approved 2026-10-27)

The patient portal adapts this world for patients and parents. Everything
in §§ 1–13 still governs the cabinet (practice) app unchanged; this section
says where the portal follows those rules and where it departs from them. The
`portal-*` and `fam-*` tokens in the frontmatter mirror
`src/app/(public)/prototype/portal/_proto/portal.css` (scoped to `.nmp`);
shells and primitives are in `_proto/ui.tsx`, the family screens in
`_proto/variants.tsx` (variant B), the shared screens in `_proto/screens.tsx`.

### Overview

**Creative North Star: "The Family Folder"**

On phone and tablet the portal is a native-app rendition of NeuralMed: the
same ink, warm grays, indigo-for-action, Inter titles and Geist Mono body,
carried into a native grammar of large titles, a translucent tab bar, inset
grouped lists on a warm-gray ground, stacked screens with back, and bottom
sheets with a grabber. The home screen is the family: each person is a folder
in their own colour that opens into their own screen. On desktop (≥ 1024px)
the portal is the cabinet shell, square, as § 4 describes.

**Key Characteristics:**
- Two shapes from one token set: rounded on phone and tablet, every radius 0
  on desktop.
- Warm and family: one colour per person, on the folder tab, the avatar, the
  date tile and the person's header.
- Body stays Geist Mono; titles stay Inter, larger on the phone.
- Native motion with a direction: push, pop, rise; nothing else moves.

### Colors

The neutrals and indigo are the cabinet's; the portal adds a grouped ground
and a family palette.

- **Grouped Ground** (`portal-ground`): the warm-gray page behind cards and
  lists on phone and tablet (the cabinet's `surface-card` value); on desktop
  it falls back to `background`.
- **Frosted Bar** (`portal-bar`): the translucent white (dark: #202020) of the
  tab bar and the collapsed navigation bar, over `backdrop-blur-xl`.
- **Tile and Press** (`portal-tile`, `portal-press`): a step off the card, for
  the next-appointment tile inside a folder and the pressed state of rows and
  cards.
- **Family** (`fam-rose`, `fam-sky`, `fam-olive`, `fam-plum`): one per person.
  The fill stays deep in both themes so white text on it holds at least 4.5:1.
  `-ink` is the same hue as text on the page (lighter in dark); `-soft` tints
  the person's header and date tile.

**The One Person, One Colour Rule.** A person's colour marks only that
person: folder tab, avatar, date tile, header tint, chip dot. It is never a
status colour (teal, amber, orange) and never the action indigo, and those
colours never mark a person.

**The Faint-Is-Furniture Rule.** Content text in the portal (subtitles,
meta, hints, dates) uses `muted-foreground`. Only non-content glyphs, the row
chevrons, sit quieter (built as `muted-foreground` at 60%). § 2's use of
`faint` for eyebrows, placeholders and hints does not carry into portal
content.

Indigo keeps its § 1 job: action and selection (back button, active tab,
primary buttons, the confirm dot). Status badges keep § 2's tints.

### Typography

Inter for titles and Geist Mono for everything else, as § 3. The portal adds
four steps:

- **Large title** (`portal-large-title`, 32px): one per phone/tablet screen;
  collapses into the 44px navigation bar (`portal-nav-title`, 15px) once
  scrolled 44px. Desktop uses § 3's `page-title` (24px).
- **Person / flow title** (`portal-person-title`, 28px): the person screen's
  header and the sign-in and welcome steps.
- **Tab-bar label** (`portal-tab-label`, 10px mono): under each tab icon;
  also the count badges.
- **Badge** (`portal-badge`, 10px mono uppercase): status badges and the
  month on the date tile.

**The Qualifier Below Rule.** In the portal, what qualifies a title (the
date, the relation, a count) goes under it in mono xs `muted-foreground`,
never above it as an eyebrow. This replaces § 4's eyebrow-above-h1 page
pattern for the portal; section headings stay mono xs uppercase.

### Layout

- **Shape by width** (`ui.tsx`, measured on the portal frame): phone < 700px,
  tablet 700–1023px, desktop ≥ 1024px.
- **Phone:** 16px gutters, a 44px navigation bar (back button with the
  previous screen's title), the large title, content, and a bottom tab bar
  (four tabs, min 52px high, safe-area padded). No hamburger.
- **Tablet:** the phone grammar in a centred `portal-tablet-column` (42rem)
  with 24px gutters; folders sit two to a row.
- **Desktop:** § 4's practice shell: 12.5rem sidebar, 56px top bar with a
  mono uppercase breadcrumb („Portal / …”) and the bell, content
  `max-w-5xl p-8`; folders form a row of columns; back is a mono „Înapoi”
  link above the content.
- Touch targets are 44px (`portal-touch-target`); NM buttons get
  `min-height: 44px` off desktop.

### Elevation & Depth

Phone and tablet still build depth from surface steps (ground → card →
tile) and hairline `border-muted` borders. Three native devices carry a
shadow or blur, and only these:

- **Sheet lift** (`0 -8px 32px rgba(0,0,0,0.12)`): the bottom sheet above the
  scrim.
- **Segment thumb** (`0 1px 3px rgba(0,0,0,0.12)`): the selected segment of
  a segmented control.
- **Frosted bars**: the tab bar and the collapsed nav bar blur what scrolls
  under them. The overlay scrim stays `bg-ink/40`, unblurred, as § 5.

On desktop § 5 holds: borders, no shadows.

### Shapes

**The Two-Shape Rule.** Phone and tablet take the portal radii: cards and
lists 16px (`portal-card`), controls, folder tabs and tiles 12px
(`portal-ctl`), segmented controls 10px (`portal-seg`), sheet tops 22px
(`portal-sheet`), filter and person chips as pills (`portal-chip`), badges
6px (`portal-badge`). NM buttons, inputs and textareas take `portal-ctl`
off desktop. On desktop every portal radius resets to 0 and § 6 holds.

§ 6's "square everywhere" and § 11's "No rounded corners … or glassmorphism
in the app" apply to the cabinet app and to the portal's desktop shape, not
to its phone and tablet shapes.

### Components

- **Folder** (signature, `variants.tsx`): a tab in the person's colour (mono
  xs uppercase short name, the relation in lowercase, a white count pill),
  joined to a card with its top-left corner square; inside, the name (Inter
  xl), up to three waiting items in words with an indigo or amber dot, the
  next appointment on a `portal-tile` tile, the cabinets in mono 11px. When
  nothing waits: a teal check and „Nimic de făcut acum”.
- **Person header**: the opened folder, tinted `fam-*-soft`, a 64px avatar,
  the 28px name with the relation under it in `fam-*-ink`, and the waiting
  items as an inset list.
- **The Folder Becomes Header Rule.** Opening a person morphs their folder
  into the person header (view transition, `portal-morph`); back folds it
  in again. No other element morphs.
- **Inset list and row** (`List`, `Row`): rows ≥ 52px on `card`, 1px
  `border-muted` gaps, 16px radius; title sm medium, subtitle xs muted, meta
  mono 11px uppercase muted, chevron. Pressed: `portal-press`.
- **Card** (`Card`): `card` on the ground, `border-muted` and 16px on the
  phone; desktop uses the ink `border` and turns it indigo on hover.
- **Tab bar** (phone/tablet): frosted, icons 26px (stroke 2.1 active, 1.6
  idle), 10px label; active indigo, idle `muted-foreground`; count badges are
  18px `destructive` circles ringed in the ground colour.
- **Segmented** (`Segmented md`; `Tabs` on the phone): a `surface-deep` track
  with a white lifted thumb, mono xs uppercase. On desktop: a square bordered
  group with an ink selected segment; `Tabs` become § 7's underline tabs.
- **Filter pills** (`Segmented sm`, phone only): second-level filters as
  pills; selected ink with white text (inverted in dark), idle muted text.
- **Person chips** (`PersonChips`): pills with the person's dot; selected
  fills with the person's colour („Toți” selects ink).
- **Date tile** (`ApptCard`): 56px wide, `portal-ctl`, `fam-*-soft` with
  `fam-*-ink`; the day in Inter 2xl bold, the month in 10px mono.
- **Badge**: § 2's status tints, mono 10px uppercase, `portal-badge` radius.
- **Sheet** (`SheetHost`): rises from the bottom (`portal-sheet-rise`),
  rounded top, a 40×5 grabber that dismisses on a 90px drag, focus trapped,
  Escape closes; tablet caps it at 36rem. On desktop it is a centred square
  dialog that fades.
- **Status icons** (**The Icon-Not-Glyph Rule.**): form and record states use
  lucide icons with their word or `aria-label`: `CircleCheck` (teal, done),
  `CircleDashed` (amber, missing), `Building2` (`danger-strong`, at the
  cabinet). No Unicode glyphs for state.
- **Motion** (**The Direction-Is-Meaning Rule.**): a deeper screen pushes from
  the right (`portal-push`), back pops (`portal-pop`), a tab change fades,
  sheets rise; the edge swipe and device back pop one screen. Nothing else
  moves; `prefers-reduced-motion` turns all of it off.

### Do's and Don'ts

#### Do:
- **Do** take every portal radius from the `portal-*` tokens so desktop can
  reset them to 0.
- **Do** give each person exactly one `fam-*` colour and use its `-ink` for
  text and `-soft` for tints.
- **Do** put a title's qualifier under it.
- **Do** pair every status with a word or label, as § 2.

#### Don't:
- **Don't** mark a person with indigo, teal, amber or orange.
- **Don't** set portal content text in `faint`.
- **Don't** put an eyebrow above a portal title.
- **Don't** add shadows or blur beyond the sheet lift, the segment thumb and
  the frosted bars.
- **Don't** round anything on the desktop shape beyond § 6's dots, avatars
  and counts.
