---
version: alpha
name: NeuralMed
description: Light, technical, editorial design system for a Romanian medical-practice AI platform — precision instrument, not consumer app.
colors:
  primary: "#4A6AF6"
  primary-strong: "#3D55D8"
  primary-pressed: "#3448B8"
  primary-soft: "#E9EDFE"
  on-primary: "#FFFFFF"
  secondary: "#0DC0AF"
  secondary-strong: "#0AA294"
  secondary-soft: "#E2F8F5"
  surface: "#FFFFFF"
  surface-card: "#F2F0EE"
  surface-deep: "#DEDCDA"
  surface-dark: "#202020"
  surface-dark-deep: "#141414"
  on-surface: "#000000"
  on-surface-muted: "#616060"
  on-surface-faint: "#9E9E9E"
  on-dark: "#FFFFFF"
  on-dark-muted: "#9E9E9E"
  border: "#202020"
  border-muted: "#C5C2BD"
  border-on-dark: "#3D3B3B"
  error: "#E65800"
  error-soft: "#FDEEE3"
  success: "#0DC0AF"
  success-soft: "#E2F8F5"
  warning: "#E68C55"
  focus: "#005FCC"
  hitl-confirm: "#E65800"
  hitl-escalate: "#8A6100"
  hitl-trigger: "#4A6AF6"
  hitl-auto: "#616060"
  hitl-setup: "#7C58E8"
typography:
  display-1:
    fontFamily: Inter
    fontSize: 88px
    fontWeight: 700
    lineHeight: 1.0
    letterSpacing: -0.03em
  display-2:
    fontFamily: Inter
    fontSize: 64px
    fontWeight: 700
    lineHeight: 1.0
    letterSpacing: -0.03em
  h1:
    fontFamily: Inter
    fontSize: 40px
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: -0.03em
  h2:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: -0.02em
  h3:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.01em
  body:
    fontFamily: Geist Mono
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: Geist Mono
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: Geist Mono
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 0.04em
  caption:
    fontFamily: Geist Mono
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 0.04em
  micro:
    fontFamily: Geist Mono
    fontSize: 11px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: 0.04em
rounded:
  none: 0px
spacing:
  "1": 4px
  "2": 8px
  "3": 12px
  "4": 16px
  "5": 20px
  "6": 24px
  "8": 32px
  "10": 40px
  "12": 48px
  "16": 64px
  "20": 80px
  "30": 120px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-primary-hover:
    backgroundColor: "{colors.primary-strong}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-primary-pressed:
    backgroundColor: "{colors.primary-pressed}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-disabled:
    backgroundColor: "{colors.surface-deep}"
    textColor: "{colors.on-surface-faint}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-dark:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.on-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-ghost:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-ghost-hover:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 12px 20px
  button-bar:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: 20px 24px
    width: 100%
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.small}"
    rounded: "{rounded.none}"
    padding: 12px
  input-focus:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.small}"
    rounded: "{rounded.none}"
    padding: 12px
  input-error:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.small}"
    rounded: "{rounded.none}"
    padding: 12px
  badge-neutral:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.caption}"
    rounded: "{rounded.none}"
    padding: 4px 8px
  badge-accent:
    backgroundColor: "{colors.primary-soft}"
    textColor: "{colors.primary-strong}"
    typography: "{typography.caption}"
    rounded: "{rounded.none}"
    padding: 4px 8px
  badge-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.secondary-strong}"
    typography: "{typography.caption}"
    rounded: "{rounded.none}"
    padding: 4px 8px
  badge-danger:
    backgroundColor: "{colors.error-soft}"
    textColor: "{colors.error}"
    typography: "{typography.caption}"
    rounded: "{rounded.none}"
    padding: 4px 8px
  card:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "{spacing.4}"
  card-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "{spacing.4}"
  card-dark:
    backgroundColor: "{colors.surface-dark}"
    textColor: "{colors.on-dark}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "{spacing.4}"
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "{spacing.6}"
  table-header:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.caption}"
    rounded: "{rounded.none}"
    padding: 8px 12px
  table-cell:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.small}"
    rounded: "{rounded.none}"
    padding: 8px 12px
  section-chip-number:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.none}"
    height: 28px
    padding: 0 8px
  section-chip-label:
    backgroundColor: "{colors.surface-deep}"
    textColor: "{colors.on-surface}"
    typography: "{typography.caption}"
    rounded: "{rounded.none}"
    height: 28px
    padding: 0 12px
  nav:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    height: 64px
    padding: 0 24px
---

# NeuralMed Design System

## Overview

NeuralMed automates the work around the medical act — reception, clinical documentation, follow-up, CNAS billing — for owner-led Romanian clinics, without ever automating the clinical decision. The design must read as a **precision instrument used mid-consultation**, not a friendly consumer app: light, technical, editorial. The emotional targets are *calm, competent, exact* — the visual equivalent of the "calm, competent colleague" brand voice. Its two defining anti-patterns: it must never look like generic AI-hype SaaS (gradients on buttons, glassmorphism, rounded pills), and it must never let decoration compete with clinical content. Derived from the Oberon editorial system with brand colors sampled from the NeuralMed logo; canonical source artifacts live in `docs/NeuralMed Design System/`.

## Colors

A white page with warm-gray panels and near-black ink. `surface` (#FFFFFF) is the page; `surface-card` (#F2F0EE) carries cards, panels, and chips; `surface-dark`/`surface-dark-deep` (#202020/#141414) are reserved for high-contrast blocks (pricing, stats, footer) — at most 1–2 background colors per screen. `primary` indigo #4A6AF6 (the "Neural" in the logo) is the *only* accent: CTAs, links, active states, focus — used sparingly so it always means "interactive." `secondary` teal #0DC0AF (the "Med") doubles as `success` and is reserved for confirmed/positive states in the app; on the marketing landing, confirmed states render indigo instead (founder decision — teal was removed from the landing). The brand gradient (#0EC1AB → #239AEA → #506DF9) exists **only** in the logo mark and rare hero moments, never on UI controls. The five HITL tokens (`hitl-confirm` ■, `hitl-escalate` ▲, `hitl-trigger` ▶, `hitl-auto` ○, `hitl-setup` ◇) color the human-in-the-loop state system; each state always pairs its glyph with its color — color is never the sole cue. Body text is #000000 on white (AAA); `on-surface-muted` #616060 on white passes AA for secondary text; never set text in `on-surface-faint` below 14px.

## Typography

Two typefaces with strict, non-overlapping roles. **Inter** (400–700) carries display and headings only: huge, tight (`-0.03em`, line-height 1.0–1.15), always sentence case — "Documentation that finishes when the visit does," never Title Case. **Geist Mono** carries *everything else*: body, buttons, labels, captions, tables, stats, code. Mono labels and buttons are always UPPERCASE with `+0.04em` tracking (`label`/`caption` tokens) — this treatment is the system's most recognizable text signature. The scale runs display-1 (88px hero) → display-2 (64px section) → h1/h2/h3 (40/28/20) → body 16 → small 14 → caption 12 → micro 11; use at most 3–4 sizes per screen and build hierarchy from size, weight, and color — never a third typeface. The wordmark is set in Satoshi Bold indigo (brand asset, not a UI face). Romanian diacritics (ă â î ș ț) are verified in both families.

## Layout

A 4px base grid at compact density: 4–8px within tight clusters, 12–16px inside groups, 24–32px between groups, 48px+ for section breaks, 120px (`spacing.30`) between page sections. Content max-width is 1520px with 40px gutters. Sections are column-flex with gap 0 — rhythm comes from padding, and the signature 1px hairline grid (solid #202020 or dashed #C5C2BD) runs through sections, splitting them into 2–3 columns with dashed vertical rules. Navigation is a fixed top row — logo left, boxed CTA right. Density serves physicians doing repeated daily work: information-dense but never cramped, with the grid lines doing the visual organizing that whitespace does in looser systems.

## Elevation & Depth

The system is completely flat: **borders over shadows, always**. Separation comes from 1px solid #202020 hairlines, 1px dashed #C5C2BD hairlines (grid lines, connectors), or a surface-color change — never from box-shadows, blur, or backdrop-filter. Dialogs sit on a 60% black scrim with a 1px border instead of a drop shadow. Layering uses a plain z-index scale (0–10). This flatness is a deliberate trust signal: clinical software should look like a document, not a game — nothing floats, nothing glows.

## Shapes

Radius is **0 on everything** — buttons, inputs, cards, chips, dialogs, images. No pills, no rounded corners, no circles except the logo mark itself. The square language signals precision and editorial seriousness; a single rounded element would read as a foreign object. Decorative geometry comes instead from the motif set: accent squares (section-chip numbers), corner-bracket markers (2px L-strokes in primary at the top-left of stats/callouts), small square nodes on dashed connector lines, and unicode glyphs (`→ ↗ ✓ ×`) set in Geist Mono.

## Components

**Buttons** (`button-*`): mono uppercase labels, weight 500, sharp corners, 150ms ease-out transitions. Primary fills indigo and darkens through `primary-strong` (hover) to `primary-pressed`; ghost has a 1px ink border on white and tints to `surface-card` on hover; dark fills ink; danger fills #E65800; `button-bar` is the full-width flush bar variant that sits in the grid. Disabled = `surface-deep` bg + `on-surface-faint` text, never opacity. The `→` arrow prefix reveals on hover. **Inputs** (`input*`): white field, 1px ink border, zero radius, mono 14px; focus swaps the border to `primary` (plus the #005FCC outline); error swaps it to `error`; labels above in caption-style mono uppercase. **Badges** (`badge-*`): square chips, mono uppercase 12px, flat soft-color tints per tone. **Cards** (`card*`): flat panels — warm-gray with ink border (default), white outline, or dark; padding from `spacing.4`. **Tables**: `table-header` in caption mono uppercase on `surface-card`, `table-cell` small mono on white, 1px row hairlines, no zebra striping. **Dialog**: white, 1px border, on the scrim. **Section chips**: the `01 INTRO` motif — accent number square + gray label chip, both 28px tall. **Nav**: 64px fixed row, hairline bottom border. Iconography: unicode first; if a glyph set is unavoidable, Lucide at stroke-width 1.5, 16–20px, #202020.

## Do's and Don'ts

**Do:**
- Use 1px hairlines (solid ink / dashed muted) for all separation and structure — let the grid organize the page.
- Set every label, button, stat, and caption in Geist Mono UPPERCASE `+0.04em`; keep Inter for sentence-case headings only.
- Reserve indigo for interactive elements so color = affordance; pair every HITL state color with its glyph (■ ▲ ▶ ○ ◇).
- Keep screens to 1–2 background colors and 3–4 type sizes; prove claims with short quantified numbers ("5–10 min/patient").
- Honor `prefers-reduced-motion`; keep transitions 150ms ease-out (300ms page-level), fades and small translates only.
- Use grayscale/duotone technical imagery (dithered dot-texture motif) when imagery is needed at all.

**Don't:**
- No rounded corners, pills, or circles — radius is 0 everywhere, no exceptions.
- No box-shadows, blur, glassmorphism, or gradients on UI controls — the brand gradient lives only in the logo mark and rare hero moments.
- No emoji, exclamation marks, superlatives, or AI-hype visuals; no color photography or illustrations.
- Never use color as the sole carrier of state meaning (grayscale-safe is a hard requirement for HITL states).
- Never signal disabled with opacity, hover with shadows, or focus with box-shadow (focus = 1px #005FCC outline).
- Never add a third typeface, zebra striping, or an icon library when a unicode glyph (`→ ✓ ×`) will do.
