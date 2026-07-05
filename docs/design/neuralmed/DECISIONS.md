# NeuralMed — open decisions taken (for the build)

## Character form

Two overlapping 95r circle **outlines** + solid vesica-lens core (`#char-core`) where they meet; 5-bar voice waveform inside the core; single 8px accent node at the top seam. Faceless, geometric, logo-derived. Per user instruction the character is **all-indigo `#4a6af6`** (brief's deep teal dropped), waveform bars **white**. Breathing = 5.4s scale 1.000→1.035; speaking = wave duration 3.2s→0.62s.

## Color

- DS palette governs: page `#ffffff`, surface `#f2f0ee`, ink `#202020`, neutrals ladder, primary indigo `#4a6af6`. Teal removed everywhere per user instruction (confirmed-state also indigo on the landing).
- App HITL five states (grayscale-safe glyph + color, color never sole cue):
  - ■ Mandatory confirmation `#e65800` (DS danger)
  - ▲ Conditional escalation `#8a6100` (derived amber — DS has no warning hue; oklch-matched to palette)
  - ▶ Human trigger / auto execution `#4a6af6`
  - ○ No human `#616060`
  - ◇ One-time setup `#7c58e8` (derived violet, same chroma family as primary)

## Type

Inter (display/headings, sentence case, -0.03em) + Geist Mono (everything else, labels uppercase +0.04–0.06em) per DS. Wordmark set as "NeuralMed" in **Satoshi Bold, indigo** per user instruction (Fontshare CDN). Diacritics verified in Inter/Geist Mono (ă â î ș ț).

## Motion timings

Entrances 0.65s `cubic-bezier(.22,1,.36,1)` (≈power3.out), stagger 40ms; stroke draw-ons 1.15s; name cycle 2.8s period, char stagger 45ms in / 28ms out; character journey scroll-scrubbed (lerp k=0.16 in-artifact → `scrub:1` in GSAP). Full plugin mapping in `gsap-spec.md`.

## Copy

Brief's lines polished, RO primary (persisted toggle, EN secondary). Names cycle: Meddo → Ava → Ioana → Alex (tweakable prop). Pricing framed as "Salariul meu" — €149/349/599 tiers from product docs + per-seat note.

## App

One DC (`Meddo App.dc.html`), 7 nav views: Azi, Scrib, Formulare, Asistent, Recepție, Clinică, Stări HITL (the designed legend + grayscale proof toggle). RO-only (work register). Tier chip in header: Tier 2 · Clinic (PHI, indigo) vs Tier 1 · Operațional (gray) — reception/clinic views get warmer bg. Prescription confirm is per-line only (no bulk control exists); every assistant action sits behind a ■ confirmation card; push-to-talk is hold-to-speak; clinical answers on-screen by default.

## Audio

Silent placeholder per user choice: sound-on control + speaking waveform states wired; real VO ships in product.
