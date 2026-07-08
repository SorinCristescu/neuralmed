# Meddo Landing — GSAP Animation Specification

Production stack: **GSAP 3 + ScrollTrigger + SplitText + MorphSVG + DrawSVG + MotionPathPlugin**.
Source artifact: `Meddo Landing.dc.html`. Every animated element has a named, addressable target (id or data-attribute) listed below. The in-artifact motion (IntersectionObserver + rAF lerp + CSS transitions) is a proof of narrative; replace each mechanism 1:1 with the plugin named here.

Global motion language: `power3.out` for entrances, `expo.out` for the character, durations 0.5–0.9s, stagger 0.04s, scrub `1` (1s catch-up) for scroll-driven tweens. Respect `prefers-reduced-motion: reduce` — kill all ScrollTriggers, jump to end states.

---

## 1. The character rig

| Target | What it is |
|---|---|
| `#char-rig` | fixed 320×320 container — the ONLY element that translates/scales |
| `#meddo-char` | the SVG |
| `#char-breath` | inner group — idle breathing |
| `#char-ring-left`, `#char-ring-right` | the two overlapping circles |
| `#char-core` | the vesica/lens "presence core" path |
| `#char-wave` | 5 `<rect>` voice bars inside the core |
| `#char-node` | small accent square at the top seam |
| `#dock-plate` | white plate behind the docked character |
| `#dock-caption` + `#narr-ro` / `#narr-en` + `#dock-line` | narrator caption in the dock |
| `#hero-char-slot`, `#closing-char-slot` | layout anchors (empty divs) the rig maps onto |

### 1a. Journey: center → lower-right dock → center (ScrollTrigger + MotionPath)
Replace the rAF-lerp in `_initRig()`.

```js
// Leg 1: hero → dock
gsap.to("#char-rig", {
  scrollTrigger: { trigger: "#s-not", start: "top 90%", end: "top 25%", scrub: 1 },
  motionPath: { path: [heroCenter, {x: mid.x, y: mid.y - vh*0.16}, dockPos], curviness: 1.2 },
  scale: 0.36, transformOrigin: "50% 50%", ease: "none"
});
// Leg 2: dock → closing slot (mirror of leg 1)
gsap.to("#char-rig", {
  scrollTrigger: { trigger: "#s-hire", start: "top 85%", end: "top 30%", scrub: 1 },
  motionPath: { path: [dockPos, {…arc…}, closingCenter], curviness: 1.2 },
  scale: closingScale, ease: "none"
});
```
Positions are computed from `#hero-char-slot` / `#closing-char-slot` rects on resize (`ScrollTrigger.refresh()`); dock = `(vw−108, vh−112)`, scale 0.36.
`#dock-plate` opacity 0→1 and `#dock-caption` opacity/x fade tied to leg-1 `onUpdate` progress > 0.85.

### 1b. Resting ↔ speaking (MorphSVG + timeline)
- Resting: `#char-wave` rects at `scaleY:0.22`, slow sine loop (`nmBreath` 5.4s on `#char-breath` → GSAP `yoyo:true, repeat:-1, duration:2.7, scale:1.035`).
- Speaking: timeline `charSpeak` — per-bar `scaleY` random-walk at 0.31s intervals (`repeatRefresh:true`), plus **MorphSVG** on `#char-core` between `#char-core` (lens) and a 4%-softened variant path (store as `data-morph-speaking` on the path). Trigger: sound toggle, narrator caption change, name-cycle tick. In-artifact equivalent: `data-speaking="1"` attribute.

### 1c. Name cycle (SplitText)
Target: `.name-cycle` (one per language in the H1).
```js
const split = new SplitText(el, {type: "chars"});
tl.from(split.chars, {y: "0.55em", opacity: 0, stagger: 0.045, duration: 0.5, ease: "power3.out"})
  .to(split.chars, {y: "-0.55em", opacity: 0, stagger: 0.028, duration: 0.4}, "+=2.0");
```
Names prop: `Meddo, Ava, Ioana, Alex` (cycle 2.8s). On each swap, pulse `charSpeak` for 0.9s.

## 2. Headings & copy reveals

- `[data-split]` headings → **SplitText** `type:"words"` (words survive RO diacritics; do NOT split RO text into chars mid-word), `y:20, opacity:0, stagger:0.04, duration:0.65, ease:"power3.out"`, ScrollTrigger `start:"top 84%"`, `once:true`.
- `[data-rv]` blocks → same tween, no split.
- In-artifact equivalent: `[data-w]` spans + IO in `_splitAll()`/`_initReveals()`.

## 3. Capability diagrams (per-section, ScrollTrigger `start:"top 80%"`, once)

All strokes marked `[data-draw]` → **DrawSVG** `from:"0%"`, 1.15s, delay 0.25 + i*0.2.
All `[data-pop]` → `y:20→0, opacity, stagger 0.04`. All `[data-grow]` bars → `scaleY:0→1, transformOrigin:"bottom"`.

| Section | Named targets (order of choreography) |
|---|---|
| 03 Journey | `#dgm-journey-line` (DrawSVG L→R) → `#dgm-journey-node-1…6` (pop, stagger) → `#dgm-journey-loop` + `#dgm-journey-loop-head` (DrawSVG, dashed return arc) |
| 04 Always-on | `#dgm-always-ring` (DrawSVG 360°) → `#dgm-always-ticks` → channel boxes → `#dgm-always-ch-1…3` (DrawSVG toward the clock) |
| 05 Scribe | `#dgm-scribe-listen` bars pop → `#dgm-scribe-flow` (DrawSVG) → `#dgm-scribe-doc` rect (DrawSVG perimeter) → `#dgm-scribe-fields` (pop) → `#dgm-scribe-check-1/2` → `#dgm-scribe-sig` (DrawSVG — the signature is the finale, 1.4s `power1.inOut`) |
| 06 Paperwork | `#dgm-paper-form-3→2→1` (stagger pop) → `#dgm-paper-arrow` (DrawSVG) + `#dgm-paper-arrow-head` → `#dgm-paper-box` → `#dgm-paper-check` |
| 07 Ask | `#dgm-ask-q` pop → `#dgm-ask-link` (DrawSVG, Q→answer) → `#dgm-ask-card` → `#dgm-ask-voice` bars |
| 08 I act | `#dgm-act-cmd` → `#dgm-act-arrow-1` (DrawSVG) → `#dgm-act-step-1` → `#dgm-act-arrow-2` → `#dgm-act-step-2` → `#dgm-act-link` → `#dgm-act-confirm-card` (pop + 2px border flash `#e65800`→`#202020`) |
| 09 Cost | `#dgm-cost-axis` (DrawSVG) → `#dgm-cost-bar-1…3` (grow, stagger 0.12) → `#dgm-cost-bracket` → `#dgm-cost-bar-me` (grow, 0.3s later — the punchline) |

## 4. Narrator dock

`[data-narr-ro]` / `[data-narr-en]` attrs on each section drive `#narr-ro`/`#narr-en` text swap; `#dock-line` width 0→110px (`0.6s ease`). Production: ScrollTrigger per section `start:"top 55%", end:"bottom 45%"`, `onEnter/onEnterBack` → caption swap + `charSpeak.restart()`.

## 5. Misc

- Sound affordance `#sound-btn` + `[data-wavebar]` bars: idle 2.9s loop → 0.6s when `data-sound="on"` (GSAP: `timeScale(4.8)` on the wave timeline).
- Scroll cue `#cue-arrow`: `y:7, yoyo, repeat:-1, 0.9s sine.inOut`.
- Nav CTA / hero CTA: existing DS hover states, no GSAP.
- Closing name input `#name-input` → `#hire-react` + `.typed-name`: opacity/y 0.5s on ≥2 chars, pulse `charSpeak`.
- Language toggle `[data-setlang]` re-runs SplitText on swapped copy (revert splits first: `split.revert()`).

## 6. Reduced motion

`gsap.matchMedia()` with `(prefers-reduced-motion: reduce)`: no journey (rig stays in hero flow, a static copy shown in dock/closing), no split reveals (set final states), DrawSVG set to 100%.
