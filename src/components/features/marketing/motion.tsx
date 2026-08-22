"use client";

import * as React from "react";
import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";

// The attribute-driven reveal contract shared by every marketing page
// (and the landing, which layers narrator/character on top — see
// landing/motion.ts). A section opts in with `data-reveal`; inside it
// [data-rv] / [data-pop] rise in, [data-grow] bars grow from the baseline,
// [data-draw] strokes draw on, and [data-split] headings reveal word by
// word. Id-agnostic: a new page needs no motion code, only the attributes.

export const EASE = "power3.out";

export function applyReveals(root: HTMLElement, splits: SplitText[]) {
  root.querySelectorAll<HTMLElement>("[data-split]").forEach((el) => {
    // Split each language span separately; words survive RO diacritics.
    const targets = el.querySelectorAll(":scope > [data-l]");
    const split = new SplitText(targets.length ? targets : el, {
      type: "words",
    });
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
    const pops = sec.querySelectorAll("[data-pop]");
    const grows = sec.querySelectorAll("[data-grow]");
    const draws = sec.querySelectorAll("[data-draw]");
    if (!pops.length && !grows.length && !draws.length) return;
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
  });

  // Count-up stats: [data-count="1200"] animates from 0 to the number while
  // keeping any prefix/suffix text the element already carries.
  root.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
    const target = Number(el.dataset.count);
    if (!Number.isFinite(target)) return;
    const suffix = el.dataset.suffix ?? "";
    const prefix = el.dataset.prefix ?? "";
    const obj = { v: 0 };
    gsap.to(obj, {
      v: target,
      duration: 1.4,
      ease: "power2.out",
      scrollTrigger: { trigger: el, start: "top 85%", once: true },
      onUpdate: () => {
        el.textContent = `${prefix}${Math.round(obj.v)}${suffix}`;
      },
    });
  });

  // Screenshot placeholders tilt toward the pointer (subtle 3D card).
  root.querySelectorAll<HTMLElement>("[data-tilt]").forEach((card) => {
    const rx = gsap.quickTo(card, "rotationX", { duration: 0.4, ease: EASE });
    const ry = gsap.quickTo(card, "rotationY", { duration: 0.4, ease: EASE });
    gsap.set(card, { transformPerspective: 900 });
    const move = (e: PointerEvent) => {
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      rx(-py * 6);
      ry(px * 6);
    };
    const leave = () => {
      rx(0);
      ry(0);
    };
    card.addEventListener("pointermove", move);
    card.addEventListener("pointerleave", leave);
  });
}

export function useRevealMotion(
  rootRef: React.RefObject<HTMLDivElement | null>,
) {
  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    gsap.registerPlugin(ScrollTrigger, SplitText, DrawSVGPlugin);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const splits: SplitText[] = [];
    const ctx = gsap.context(() => applyReveals(root, splits), root);
    return () => {
      splits.forEach((s) => s.revert());
      ctx.revert();
    };
  }, [rootRef]);
}

// Client wrapper a page body sits in: runs the reveal choreography on its
// own subtree, so pages compose inside the shared shell without double-
// animating the chrome.
export function MotionRoot({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  useRevealMotion(ref);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
