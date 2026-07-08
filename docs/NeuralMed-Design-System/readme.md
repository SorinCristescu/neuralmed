# NeuralMed Design System

**NeuralMed** (product working name in planning docs: *Meddo*) automates the work around the medical act for small owner-led clinics in Romania — AI reception (WhatsApp booking + phone fallback), an AI Scribe for Romanian clinical documentation, patient follow-up and chronic-patient recall, and CNAS/SIUI billing — while never automating the clinical decision itself. The physician confirms, decides, and signs; nothing enters the record without an explicit click.

- **Buyer/primary user:** the owner-physician of a solo practice or 2–6 doctor clinic (Bucharest first).
- **Platform:** web (Next.js PWA). Patients interact via WhatsApp/phone/portal.
- **Pricing:** per-clinic subscription (Starter €149 / Professional €349 / Premium €599) + per-onboarded-doctor seats.

## Sources

- `oberon-design/` (mounted, read-only) — reverse-engineered design package of the **Oberon** Framer template (`https://oberon.framer.website/`): tokens, references (DESIGN/LAYOUT/COMPONENTS/INTERACTIONS/ANIMATIONS), screenshots, and Inter + Geist Mono TTFs. This is the visual ground truth for layout, type, spacing, and component shapes.
- `docs/` (mounted, read-only) — Meddo/NeuralMed product corpus: VISION.md, product-vision.md, prd-en.md, functional-spec-en.md, assistant-spec-en.md, customer-journey-en.md, process-flows-en.md, reports-and-notifications-en.md, technical-architecture-en.md, product-roadmap.md. Ground truth for product content, copy, and tone.
- `uploads/neuralmed-logo.png`, `uploads/neuralmed-logo-wordmark.png` — brand marks (copied to `assets/logos/`).

**Brand-color decision (per user instruction):** primary and secondary are sampled from the logo — primary indigo `#4a6af6` ("Neural"), secondary teal `#0dc0af` ("Med"), mark gradient `#0ec1ab → #239aea → #506df9`. These replace Oberon's orange/cyan accents; everything else (neutrals, borders, grid, type) follows Oberon.

## CONTENT FUNDAMENTALS

**Voice: the calm, competent colleague.** Physician-to-physician, plain and direct, zero AI hype. Leads with time saved and control retained — never technology for its own sake.

- **Core message:** "Less time on documentation. More time with the patient."
- **Say what it is NOT first:** every page opens with negation before affirmation. *"The AI doesn't generate a diagnosis — it drafts the note from what was said. You confirm, you decide, you sign, same as now."*
- **Person:** "you" = the physician; "we" is rare and factual. Patient-facing automation always identifies itself: *"You've reached Practice X — you're speaking with an automated assistant."*
- **Casing system (from Oberon):** big headlines in **sentence case** Inter ("Automate client operations with AI systems" pattern → "Documentation that finishes when the visit does"). Everything mono — labels, buttons, captions, stats — is **UPPERCASE**: `SCHEDULE AN ASSESSMENT`, `CUT ADMIN TIME BY UP TO 50%`.
- **Numbers as proof:** short quantified claims ("5–10 min/patient", ">70% of drafts confirmed without major edits", "50%+ documentation time down"). No superlatives, no exclamation marks.
- **Emoji: never.** The tone is clinical-calm; humor and hype are both absent.
- **Romanian-first product**; this system's specimen copy is English (matching the docs' -en variants) — real UI ships bilingual.

## VISUAL FOUNDATIONS

**Atmosphere:** light, technical, editorial — a precision instrument, not a friendly consumer app. White page, warm-gray panels, near-black ink, one indigo accent used sparingly, teal reserved for confirmed/positive states.

- **Color:** page `#ffffff`; surface `#f2f0ee` (warm gray, cards/panels/chips); deep neutrals ladder `#dedcda → #c5c2bd → #9e9e9e → #616060 → #3d3b3b`; border ink `#202020`. Dark sections (`#202020`/`#141414`) for pricing/footer/stat blocks — max 1–2 background colors per page. Primary `#4a6af6` for CTAs/links/active; teal `#0dc0af` for confirmed/success; danger `#e65800`; the brand gradient appears ONLY in the logo mark and rare hero moments, never on UI controls.
- **Type:** Inter (400/500/600/700) for headings — huge, tight (`letter-spacing:-0.03em`, line-height ~1.0–1.15), sentence case. Geist Mono for *everything else*: body, buttons, labels, captions, tables, stats — uppercase with `+0.04em` tracking for labels. Max 3–4 sizes per screen. Hierarchy via size/weight/color, never extra fonts.
- **Spacing:** 4px base grid, compact density. Scale 4→120px; sections separated by ~120px; content max-width 1520px. Tight 4–8, groups 12–16, sections 24–32, breaks 48+.
- **Corners: none.** Radius is 0 everywhere. No pills, no rounded cards.
- **Borders over shadows:** flat system. Separation = 1px solid `#202020` or 1px **dashed** `#c5c2bd` hairlines (the signature vertical/horizontal grid lines that run through sections). No box-shadows, no blur/backdrop-blur, no zebra striping.
- **Backgrounds:** flat color fields plus a dithered/halftone dot-texture motif (grayscale pixel-noise imagery in the source). Imagery is grayscale/duotone, technical. No photography in color, no illustrations.
- **Signature motifs:** ① numbered section chips — accent square with white mono number + gray label chip (`01 INTRO`); ② corner-bracket markers (`⌐` L-shaped 2px strokes in accent) at the top-left of stats/callouts; ③ full-width rectangular bar-buttons that sit flush in the grid; ④ dashed connector lines with small square nodes.
- **Interaction:** transitions `150ms ease-out` (300–500ms for page-level). Hover = background shifts to `#f2f0ee` (on white) or opacity 0.9 (on filled); links hover darker. Focus = `outline: 1px auto #005fcc` (outline, never box-shadow). Press = darker step (`#3d55d8`). Disabled = muted colors, never opacity. Motion is subtle: fades and small translate-ins; respect `prefers-reduced-motion`.
- **Layout:** column-flex sections, centered, gap 0 — spacing carried by padding on the grid. Dashed vertical rules split sections into 2–3 columns. Fixed top nav row: logo left, boxed CTA right.

## ICONOGRAPHY

- **No icon library** in the source (explicitly "Icon library: not detected"). Icons are inline SVG glyphs (`.svgContainer`), used rarely: small file/document pictograms and the logo mark.
- **Unicode as icons:** arrows `→` prefix CTAs on hover; brackets and box-drawing characters serve as decorative markers. This is the preferred first resort.
- **Rule for new work:** use `→ ↗ ✓ ×` unicode in Geist Mono first; if a real glyph set is needed, use **Lucide** from CDN at `stroke-width:1.5`, 16–20px, `#202020` — a substitution, flagged here because the source ships no set of its own.
- **Emoji: never.**
- **Logos:** `assets/logos/neuralmed-logo.png` (mark), `assets/logos/neuralmed-wordmark.png` (full lockup). On dark, use the same assets (they hold up on `#202020`); don't recolor, stretch, or add effects. Wordmark in text contexts may be set as `NEURALMED` in Geist Mono Bold uppercase.

## Index

- `styles.css` — global entry; imports everything in `tokens/`
- `tokens/` — `colors.css`, `typography.css`, `spacing.css`, `effects.css`, `fonts.css` (@font-face), `base.css`
- `assets/logos/` — logo mark + wordmark PNGs; `assets/fonts/` — Inter + Geist Mono TTFs
- `guidelines/` — foundation specimen cards (Design System tab)
- `components/` — reusable primitives (see below)
- `ui_kits/website/` — marketing site recreation (Oberon layout, NeuralMed brand + copy)
- `ui_kits/app/` — NeuralMed clinic app (scribe review, schedule, recall)
- `SKILL.md` — agent skill entry point

### Component inventory (from source: Navigation, Footer, Badge, Button, Input + patterns Card/Table/Modal + motifs)

- `components/core/` — Button, Input, Badge, Card, Table, Dialog, SectionChip, Stat, NavBar, Footer

**Intentional additions:** `SectionChip` and `Stat` formalize the numbered-chip and corner-bracket motifs visible throughout the source screenshots; they're required to reproduce any Oberon-style page.

**Not in source, deliberately omitted:** Toast, Avatar, Tabs, Select, Switch — no counterpart detected.
