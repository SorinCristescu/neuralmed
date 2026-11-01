"use client";

import * as React from "react";
import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";

// Shared motion contract for the marketing illustrations (marketing/
// illustrations/*). The SVG markup is the static frame and the reduced-motion
// view. With motion allowed, `build` returns an entrance (played once, when
// the illustration first enters the viewport) and a repeating loop; the loop
// runs only while the illustration is on screen and the tab is visible.
//
// The root (an SVG or, for composed art, an HTML element) carries
// `data-nm-loop`; landing.css keeps it transparent until
// `data-ready` is set here, so an above-the-fold illustration never flashes
// its finished state before the entrance starts.

export type IllustrationTimelines = {
  entrance: gsap.core.Timeline;
  loop: gsap.core.Timeline;
};

export function useIllustrationLoop<T extends HTMLElement | SVGElement>(
  ref: React.RefObject<T | null>,
  build: (root: T) => IllustrationTimelines,
) {
  React.useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      svg.dataset.ready = "";
      return;
    }
    gsap.registerPlugin(DrawSVGPlugin, MotionPathPlugin);

    let visible = false;
    let entered = false;
    const ctx = gsap.context(() => {
      const { entrance, loop } = build(svg);
      entrance.pause();
      loop.pause();
      svg.dataset.ready = "";

      const sync = () => {
        const on = visible && !document.hidden;
        if (on && !entered) {
          entered = true;
          entrance.play();
        }
        if (on && entrance.progress() === 1) loop.play();
        else if (!on) loop.pause();
      };
      entrance.eventCallback("onComplete", sync);
      const io = new IntersectionObserver(
        ([e]) => {
          visible = e.isIntersecting;
          sync();
        },
        { threshold: 0.35 },
      );
      io.observe(svg);
      document.addEventListener("visibilitychange", sync);
      return () => {
        io.disconnect();
        document.removeEventListener("visibilitychange", sync);
      };
    }, svg);
    return () => {
      ctx.revert();
      delete svg.dataset.ready;
    };
  }, [ref, build]);
}

/** cubic-bezier(0.22, 1, 0.36, 1)-like settle, as the site's reveals. */
export const SETTLE = "power3.out";
/** cubic-bezier(0.65, 0, 0.35, 1): travel along a line. */
export const TRAVEL = "power2.inOut";

export const MONO = { fontFamily: "var(--font-geist-mono)", fontSize: "9.5px", letterSpacing: ".05em" } as const;
export const SMALL = { ...MONO, fontSize: "8.5px" } as const;
/** Spoken or written content (transcript lines, field values): no tracking. */
export const QUOTE = { fontFamily: "var(--font-geist-mono)", fontSize: "9px" } as const;
