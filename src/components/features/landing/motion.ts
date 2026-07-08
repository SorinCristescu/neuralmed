import * as React from "react";
import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";

import { createLandingAudio, type LandingAudio } from "./audio";

// The landing's scroll choreography, per docs/…/gsap-spec.md: SplitText
// word reveals on [data-split], entrance tweens on [data-rv]/[data-pop]/
// [data-grow], DrawSVG on [data-draw], the narrator dock, the name cycle,
// and the character's journey (hero → lower-right dock → closing slot).
//
// One deliberate deviation from the spec: the rig journey runs on
// gsap.ticker with live-rect lerp (the artifact's proven mechanism) instead
// of the spec's ScrollTrigger+MotionPath recipe. Before the dock handoff
// the character must TRACK the hero slot as it scrolls away — a fixed
// scroll-scrubbed path can't follow an in-flow anchor, and the spec's
// recipe would leave the character glued to the viewport while the hero
// text scrolls. Same easing, same curve, same thresholds as the artifact.

const NAMES = ["Meddo", "Ava", "Ioana", "Alex"];
const EASE = "power3.out";

type MotionControls = {
  // Pulse the voice bars for `ms` (no-op while sound is on — Ava's real audio
  // drives the bars then).
  speak: (ms: number) => void;
  // Sound toggle: enables audio and plays the greeting on turn-on, stops on
  // turn-off.
  setSound: (on: boolean) => void;
  // Speak the visitor's typed name via the live TTS route (no-op muted).
  playName: (name: string) => void;
};

export function useLandingMotion(
  rootRef: React.RefObject<HTMLDivElement | null>,
): MotionControls {
  const soundRef = React.useRef(false);
  const speakTimeout = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // The audio controller is created in the effect (it needs the mounted root to
  // drive data-speaking); the callbacks below reach it through this ref.
  const audioRef = React.useRef<LandingAudio | null>(null);

  // The speaking signal lives on the MorphingLogo's own root (it observes
  // its data-speaking to set its morph tempo). speak() is a transient pulse
  // (scroll narrator, name-cycle tick); setSound() holds it on.
  const speak = React.useCallback(
    (ms: number) => {
      const logo = rootRef.current?.querySelector("[data-morphing-logo]");
      if (!logo || soundRef.current) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      logo.setAttribute("data-speaking", "1");
      if (speakTimeout.current) clearTimeout(speakTimeout.current);
      speakTimeout.current = setTimeout(() => {
        if (!soundRef.current) logo.setAttribute("data-speaking", "0");
      }, ms);
    },
    [rootRef],
  );

  const setSound = React.useCallback((on: boolean) => {
    soundRef.current = on;
    // Audio owns data-speaking while enabled: turning on plays the greeting
    // (which animates the bars for its real duration); turning off stops
    // playback and clears the signal.
    audioRef.current?.setEnabled(on);
    if (on) audioRef.current?.playClip("greeting");
  }, []);

  const playName = React.useCallback((name: string) => {
    audioRef.current?.playName(name);
  }, []);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    gsap.registerPlugin(ScrollTrigger, SplitText, DrawSVGPlugin);
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    const splits: SplitText[] = [];
    const timers: ReturnType<typeof setInterval | typeof setTimeout>[] = [];
    // Name-cycle state is tracked per slot (latest split + pending swap),
    // NOT appended to the arrays above — a new split is born every 2.8s and
    // an append-only list would grow without bound on a long-lived tab.
    const slotSplits = new Map<HTMLElement, SplitText>();
    const slotSwaps = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
    const cleanups: (() => void)[] = [];
    let tick: (() => void) | null = null;

    // Ava's voice. Drives data-speaking on the morphing logo for the real
    // duration of whatever clip is playing, so the bars animate exactly while
    // she talks. Disabled until the visitor turns sound on.
    const logo = root.querySelector("[data-morphing-logo]");
    const audio = createLandingAudio((on) =>
      logo?.setAttribute("data-speaking", on ? "1" : "0"),
    );
    audioRef.current = audio;
    cleanups.push(() => {
      audio.dispose();
      audioRef.current = null;
    });

    const ctx = gsap.context(() => {
      // ── Copy reveals (spec § 2) ─────────────────────────────────────────
      if (!reduced) {
        root.querySelectorAll<HTMLElement>("[data-split]").forEach((el) => {
          // Split each language span separately; words survive RO
          // diacritics (never chars mid-word). The .name-cycle span is
          // preserved whole as its own word unit — the cycle animates its
          // inner chars independently.
          const targets = el.querySelectorAll(":scope > [data-l]");
          const split = new SplitText(
            targets.length ? targets : el,
            { type: "words" },
          );
          splits.push(split);
          gsap.from(split.words, {
            y: 20,
            opacity: 0,
            duration: 0.65,
            ease: EASE,
            stagger: 0.04,
            scrollTrigger: { trigger: el, start: "top 84%", once: true },
          });
        });

        root.querySelectorAll<HTMLElement>("[data-reveal]").forEach((sec) => {
          const rvs = sec.querySelectorAll("[data-rv]");
          if (rvs.length) {
            gsap.from(rvs, {
              y: 20,
              opacity: 0,
              duration: 0.65,
              ease: EASE,
              stagger: 0.04,
              scrollTrigger: { trigger: sec, start: "top 84%", once: true },
            });
          }

          // ── Diagram choreography (spec § 3): pops in DOM order, bars
          //    grow from the baseline, strokes draw sequentially. ─────────
          const pops = sec.querySelectorAll("[data-pop]");
          const grows = sec.querySelectorAll("[data-grow]");
          const draws = sec.querySelectorAll("[data-draw]");
          if (pops.length || grows.length || draws.length) {
            const st = { trigger: sec, start: "top 80%", once: true } as const;
            if (pops.length) {
              gsap.from(pops, {
                y: 20,
                opacity: 0,
                duration: 0.65,
                ease: EASE,
                stagger: 0.04,
                scrollTrigger: st,
              });
            }
            if (grows.length) {
              gsap.from(grows, {
                scaleY: 0,
                transformOrigin: "50% 100%",
                duration: 0.65,
                ease: EASE,
                stagger: 0.12,
                scrollTrigger: st,
              });
            }
            draws.forEach((d, i) => {
              gsap.from(d, {
                drawSVG: "0%",
                duration: 1.15,
                ease: "power1.out",
                delay: 0.25 + i * 0.2,
                scrollTrigger: st,
              });
            });
          }
        });
      }

      // ── Narrator dock (spec § 4) ────────────────────────────────────────
      const narrRo = root.querySelector("#narr-ro");
      const narrEn = root.querySelector("#narr-en");
      const dockLine = root.querySelector("#dock-line");
      const setCaption = (sec: Element, playAudio: boolean) => {
        const ro = sec.getAttribute("data-narr-ro");
        const en = sec.getAttribute("data-narr-en");
        if (!ro) return;
        if (narrRo) narrRo.textContent = ro;
        if (narrEn) narrEn.textContent = en || ro;
        if (dockLine && !reduced) {
          gsap.fromTo(
            dockLine,
            { width: 0 },
            { width: 110, duration: 0.6, ease: "power1.out" },
          );
        }
        // Muted: a visual pulse (speak no-ops once sound is on). With sound on,
        // the section's clip plays and drives the bars. The clip id defaults to
        // the section id but a section may override it via data-narr-clip (the
        // closing "s-hire" section speaks the "s-cta" clip). Forward entry only,
        // so scrolling back up doesn't re-trigger her.
        if (soundRef.current) {
          if (playAudio) audio.playClip(sec.getAttribute("data-narr-clip") ?? sec.id);
        } else {
          speak(1500);
        }
      };
      root.querySelectorAll("[data-narr-ro]").forEach((sec) => {
        ScrollTrigger.create({
          trigger: sec,
          start: "top 55%",
          end: "bottom 45%",
          onEnter: () => setCaption(sec, true),
          onEnterBack: () => setCaption(sec, false),
        });
      });

      // ── Name cycle (spec § 1c) ──────────────────────────────────────────
      const slots = Array.from(
        root.querySelectorAll<HTMLElement>(".name-cycle"),
      );
      if (slots.length && !reduced) {
        const renderName = (el: HTMLElement, name: string, animateIn: boolean) => {
          slotSplits.get(el)?.revert();
          el.textContent = name;
          const split = new SplitText(el, { type: "chars" });
          slotSplits.set(el, split);
          if (animateIn) {
            gsap.from(split.chars, {
              y: "0.55em",
              opacity: 0,
              stagger: 0.045,
              duration: 0.5,
              ease: EASE,
            });
          }
        };
        slots.forEach((el) => renderName(el, NAMES[0], true));
        let i = 0;
        const cycle = setInterval(() => {
          i = (i + 1) % NAMES.length;
          const next = NAMES[i];
          slots.forEach((el) => {
            const chars = slotSplits.get(el)?.chars;
            if (chars?.length) {
              gsap.to(chars, {
                y: "-0.55em",
                opacity: 0,
                stagger: 0.028,
                duration: 0.4,
                ease: "power2.in",
              });
            }
            // Only the latest pending swap per slot matters — the previous
            // one fired ~2.4s ago; overwrite instead of accumulating.
            const swap = setTimeout(() => renderName(el, next, true), 430);
            slotSwaps.set(el, swap);
          });
          speak(900);
        }, 2800);
        timers.push(cycle);
      }

      // ── The character's journey (spec § 1a, artifact math) ──────────────
      const rig = root.querySelector<HTMLElement>("#char-rig");
      const heroSlot = root.querySelector<HTMLElement>("#hero-char-slot");
      const closeSlot = root.querySelector<HTMLElement>("#closing-char-slot");
      const plate = root.querySelector<HTMLElement>("#dock-plate");
      const cap = root.querySelector<HTMLElement>("#dock-caption");
      if (rig && heroSlot) {
        const clamp = (v: number, a: number, b: number) =>
          Math.max(a, Math.min(b, v));
        const smooth = (t: number) => t * t * (3 - 2 * t);
        const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
        let cx: number | null = null;
        let cy = 0;
        let cs = 1;
        // Reduced motion: no easing chase — the rig sits exactly on its
        // target each frame; the only motion left is the user's own scroll.
        const k = reduced ? 1 : 0.16;

        // Idle short-circuit: once the chase has converged, skip the frame
        // entirely (no getBoundingClientRect, no style writes) until a
        // scroll/resize dirties the layout again. Without this the ticker
        // forces layout at ~60fps forever, even on a page left idle.
        let dirty = true;
        const markDirty = () => {
          dirty = true;
        };
        window.addEventListener("scroll", markDirty, { passive: true });
        window.addEventListener("resize", markDirty);
        cleanups.push(() => {
          window.removeEventListener("scroll", markDirty);
          window.removeEventListener("resize", markDirty);
        });

        tick = () => {
          if (!dirty) return;
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const hr = heroSlot.getBoundingClientRect();
          const hero = {
            x: hr.left + hr.width / 2,
            y: hr.top + hr.height / 2,
            s: hr.width / 320,
          };
          const dock = { x: vw - 108, y: vh - 112, s: 0.288 };
          let close: { x: number; y: number; s: number } | null = null;
          let p2 = 0;
          if (closeSlot) {
            const cr = closeSlot.getBoundingClientRect();
            close = {
              x: cr.left + cr.width / 2,
              y: cr.top + cr.height / 2,
              s: cr.width / 320,
            };
            p2 = smooth(clamp((vh * 0.92 - cr.top) / (vh * 0.55), 0, 1));
          }
          // Docking must be driven by how far the hero slot has SCROLLED from
          // its resting place, not by its absolute viewport-Y. The slot rests
          // at a fixed pixel offset (justify-start), so on tall viewports it
          // sits well above vh*0.42 and the raw formula would report the
          // character part-way to the dock at scroll-top — off-centre on big
          // screens. Subtracting the resting bias pins p1 to 0 at scroll-top
          // on every screen; short viewports (slot already below 42%) keep the
          // original behaviour since their bias is 0.
          const heroRestY = hr.top + window.scrollY + hr.height / 2;
          const heroBias = Math.max(0, vh * 0.42 - heroRestY);
          const p1 = smooth(
            clamp((vh * 0.42 - hero.y - heroBias) / (vh * 0.6), 0, 1),
          );
          const quad = (
            a: { x: number; y: number; s: number },
            b: { x: number; y: number; s: number },
            t: number,
          ) => {
            const mx = (a.x + b.x) / 2;
            const my = Math.min(a.y, b.y) - vh * 0.16;
            const u = 1 - t;
            return {
              x: u * u * a.x + 2 * u * t * mx + t * t * b.x,
              y: u * u * a.y + 2 * u * t * my + t * t * b.y,
              s: lerp(a.s, b.s, t),
            };
          };
          const tgt =
            p2 > 0 && close ? quad(dock, close, p2) : quad(hero, dock, p1);
          if (cx === null) {
            cx = tgt.x;
            cy = tgt.y;
            cs = tgt.s;
          }
          cx = lerp(cx, tgt.x, k);
          cy = lerp(cy, tgt.y, k);
          cs = lerp(cs, tgt.s, k);
          rig.style.transform = `translate3d(${(cx - 160).toFixed(2)}px, ${(cy - 160).toFixed(2)}px, 0) scale(${cs.toFixed(4)})`;
          // The server can't know the viewport, so the SSR transform is a
          // guess — the rig ships hidden and appears at its REAL position
          // on the first placement (no visible hydration jump).
          if (rig.style.opacity !== "1") rig.style.opacity = "1";
          const docked = p1 > 0.85 && p2 < 0.15;
          if (plate) plate.style.opacity = docked ? "1" : "0";
          // The caption box only appears once a narrator line has been set —
          // docking can precede the first [data-narr-ro] trigger on short
          // viewports, and an empty dashed box would fade in.
          const hasLine = !!narrRo?.textContent;
          if (cap) {
            cap.style.opacity =
              hasLine && p1 > 0.96 && p2 < 0.04 ? "1" : "0";
          }
          // Converged (sub-pixel from target) → idle until the next
          // scroll/resize.
          if (
            Math.abs(cx - tgt.x) < 0.1 &&
            Math.abs(cy - tgt.y) < 0.1 &&
            Math.abs(cs - tgt.s) < 0.001
          ) {
            cx = tgt.x;
            cy = tgt.y;
            cs = tgt.s;
            dirty = false;
          }
        };
        gsap.ticker.add(tick);
      }
    }, root);

    // The character greets once on arrival (artifact: _speak(1800)).
    if (!reduced) {
      const hello = setTimeout(() => speak(1800), 400);
      timers.push(hello);
    }

    return () => {
      if (tick) gsap.ticker.remove(tick);
      cleanups.forEach((fn) => fn());
      timers.forEach((t) => {
        clearInterval(t as ReturnType<typeof setInterval>);
        clearTimeout(t as ReturnType<typeof setTimeout>);
      });
      slotSwaps.forEach((t) => clearTimeout(t));
      if (speakTimeout.current) clearTimeout(speakTimeout.current);
      splits.forEach((s) => s.revert());
      slotSplits.forEach((s) => s.revert());
      ctx.revert();
    };
  }, [rootRef, speak]);

  return { speak, setSound, playName };
}
