---
version: 1.0
name: NeuralMed
description: Light, technical, editorial design system for a Romanian medical-practice AI platform — a precision instrument, not a consumer app. Flat (radius 0), borders over shadows, indigo accent, Inter headings over Geist Mono body, full dark theme.
source: src/app/globals.css
updated: 2026-10-19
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
rounded:
  none: 0px
  full: 9999px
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
motion:
  color-transition: 150ms ease-out
  confirm-pulse: 1.6s ease-in-out infinite
  docs-arrow-swing: 0.8s ease-in-out infinite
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
