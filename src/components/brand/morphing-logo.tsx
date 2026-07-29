"use client";

import * as React from "react";
import { gsap } from "gsap";
import { MorphSVGPlugin } from "gsap/MorphSVGPlugin";

// Animated NeuralMed mark — the brand's own "speech → text" story, told as a
// six-frame sequence the founder supplied (logo-1 … logo-6). Every frame
// shares one 36×36 frame, one circle, and a single "ink" path that grows
// diagonally as the pen writes; each new frame extends that path and adds a
// row of text bars. MorphSVG tweens the path frame → frame while the new
// bars STAGGER in, so the mark reads as live transcription: the orb speaks
// and the words are written out, line by line. It loops (writes, clears,
// rewrites); a `speaking` signal speeds it to a talk cadence.
//
// Reusable anywhere: fully self-contained (its own GSAP context, no external
// CSS, mask-free), takes a brand `color`, and drives its tempo from EITHER
// the declarative `speaking` prop OR a `data-speaking` attribute written on
// its root (how the landing's scroll pulses reach it without React churn).
//
// Animation is OPT-IN via `startAnimation`. At rest the component renders the
// sequence's first frame — the bare orb, identical to logo-start.svg — which
// is exactly what the static markup already draws, so a stopped instance runs
// no timeline at all. That is what lets the assistant launcher sit still on
// every clinical page and come alive only under the pointer.

// ── The six path frames, verbatim from logo-{1..6}.svg. Each extends the
//    previous — the "ink" tail growing another step down-right. ─────────────
const P1 =
  "M7.93064 7.52822C4.71751 13.2958 5.42586 20.9233 10.3574 25.7823C15.2924 30.6448 22.9392 31.2545 28.6602 27.9483L27.1132 26.4013L26.7007 25.9888L12.3653 11.5504C12.3653 10.8932 13.0873 10.9316 13.0873 10.9316L16.3875 10.9316C16.3875 10.9316 17.1199 10.8285 17.1199 10.1065C17.1199 9.38461 16.3875 9.28146 16.3875 9.28146L9.78708 9.28146L8.85882 8.4564L7.93064 7.52822Z";
const P2 =
  "M7.93064 7.52822C4.71751 13.2958 5.42586 20.9233 10.3574 25.7823C15.2924 30.6448 22.9392 31.2545 28.6602 27.9483L27.1132 26.4013L26.7007 25.9888L15.253 14.438C15.253 13.8193 15.975 13.8193 15.975 13.8193L19.0689 13.8193C19.0689 13.8193 19.9971 13.8193 19.9971 12.9942C19.9971 12.1692 19.0689 12.1691 19.0689 12.1691L13.0873 12.1691C13.0873 12.1691 12.3653 12.2076 12.3653 11.5504C12.3653 10.8932 13.0873 10.9316 13.0873 10.9316L16.3875 10.9316C16.3875 10.9316 17.1199 10.8285 17.1199 10.1065C17.1199 9.38461 16.3875 9.28146 16.3875 9.28146L9.78708 9.28146L8.85882 8.4564L7.93064 7.52822Z";
const P3 =
  "M7.93064 7.52822C4.71751 13.2958 5.42586 20.9233 10.3574 25.7823C15.2924 30.6448 22.9392 31.2545 28.6602 27.9483L27.1132 26.4013L26.7007 25.9888L18.1407 17.3257C18.1407 16.7069 18.8626 16.7069 18.8626 16.7069L21.9566 16.7069C21.9566 16.7069 22.8848 16.707 22.8848 15.8819C22.8848 15.0569 21.9566 15.0568 21.9566 15.0568L15.975 15.0568C15.975 15.0568 15.253 15.0568 15.253 14.438C15.253 13.8193 15.975 13.8193 15.975 13.8193L19.0689 13.8193C19.0689 13.8193 19.9971 13.8193 19.9971 12.9942C19.9971 12.1692 19.0689 12.1691 19.0689 12.1691L13.0873 12.1691C13.0873 12.1691 12.3653 12.2076 12.3653 11.5504C12.3653 10.8932 13.0873 10.9316 13.0873 10.9316L16.3875 10.9316C16.3875 10.9316 17.1199 10.8285 17.1199 10.1065C17.1199 9.38461 16.3875 9.28146 16.3875 9.28146L9.78708 9.28146L8.85882 8.4564L7.93064 7.52822Z";
const P4 =
  "M7.93064 7.52822C4.71751 13.2958 5.42586 20.9233 10.3574 25.7823C15.2924 30.6448 22.9392 31.2545 28.6602 27.9483L27.1132 26.4013L26.7007 25.9888L21.1315 20.2134C21.1315 19.5946 21.9566 19.5946 21.9566 19.5946L24.2255 19.5946C24.2255 19.5946 25.1537 19.5947 25.1537 18.7696C25.1537 17.9445 24.2255 17.9445 24.2255 17.9445L18.8626 17.9445C18.8626 17.9445 18.1407 17.9445 18.1407 17.3257C18.1407 16.7069 18.8626 16.7069 18.8626 16.7069L21.9566 16.7069C21.9566 16.7069 22.8848 16.707 22.8848 15.8819C22.8848 15.0569 21.9566 15.0568 21.9566 15.0568L15.975 15.0568C15.975 15.0568 15.253 15.0568 15.253 14.438C15.253 13.8193 15.975 13.8193 15.975 13.8193L19.0689 13.8193C19.0689 13.8193 19.9971 13.8193 19.9971 12.9942C19.9971 12.1692 19.0689 12.1691 19.0689 12.1691L13.0873 12.1691C13.0873 12.1691 12.3653 12.2076 12.3653 11.5504C12.3653 10.8932 13.0873 10.9316 13.0873 10.9316L16.3875 10.9316C16.3875 10.9316 17.1199 10.8285 17.1199 10.1065C17.1199 9.38461 16.3875 9.28146 16.3875 9.28146L9.78708 9.28146L8.85882 8.4564L7.93064 7.52822Z";
const P5 =
  "M7.93064 7.52822C4.71751 13.2958 5.42586 20.9233 10.3574 25.7823C15.2924 30.6448 22.9392 31.2545 28.6602 27.9483L27.1132 26.4013L26.7007 25.9888L24.0192 23.1011C24.0192 22.4823 24.8442 22.4823 24.8442 22.4823L26.9069 22.4823C26.9069 22.4823 27.8351 22.4823 27.8351 21.6573C27.8351 20.8322 26.9069 20.8322 26.9069 20.8322L21.9565 20.8322C21.9565 20.8322 21.1315 20.8322 21.1315 20.2134C21.1315 19.5946 21.9566 19.5946 21.9566 19.5946L24.2255 19.5946C24.2255 19.5946 25.1537 19.5947 25.1537 18.7696C25.1537 17.9445 24.2255 17.9445 24.2255 17.9445L18.8626 17.9445C18.8626 17.9445 18.1407 17.9445 18.1407 17.3257C18.1407 16.7069 18.8626 16.7069 18.8626 16.7069L21.9566 16.7069C21.9566 16.7069 22.8848 16.707 22.8848 15.8819C22.8848 15.0569 21.9566 15.0568 21.9566 15.0568L15.975 15.0568C15.975 15.0568 15.253 15.0568 15.253 14.438C15.253 13.8193 15.975 13.8193 15.975 13.8193L19.0689 13.8193C19.0689 13.8193 19.9971 13.8193 19.9971 12.9942C19.9971 12.1692 19.0689 12.1691 19.0689 12.1691L13.0873 12.1691C13.0873 12.1691 12.3653 12.2076 12.3653 11.5504C12.3653 10.8932 13.0873 10.9316 13.0873 10.9316L16.3875 10.9316C16.3875 10.9316 17.1199 10.8285 17.1199 10.1065C17.1199 9.38461 16.3875 9.28146 16.3875 9.28146L9.78708 9.28146L8.85882 8.4564L7.93064 7.52822Z";
const P6 =
  "M7.93064 7.52822C4.71751 13.2958 5.42586 20.9233 10.3574 25.7823C15.2924 30.6448 22.9392 31.2545 28.6602 27.9483L27.1132 26.4013L26.7007 25.9888C26.4944 25.7825 26.7007 25.37 27.1132 25.37L28.9696 25.37C28.9696 25.37 29.8977 25.37 29.8977 24.545C29.8977 23.7199 28.9696 23.7199 28.9696 23.7199L24.8442 23.7199C24.8442 23.7199 24.0192 23.7199 24.0192 23.1011C24.0192 22.4823 24.8442 22.4823 24.8442 22.4823L26.9069 22.4823C26.9069 22.4823 27.8351 22.4823 27.8351 21.6573C27.8351 20.8322 26.9069 20.8322 26.9069 20.8322L21.9565 20.8322C21.9565 20.8322 21.1315 20.8322 21.1315 20.2134C21.1315 19.5946 21.9566 19.5946 21.9566 19.5946L24.2255 19.5946C24.2255 19.5946 25.1537 19.5947 25.1537 18.7696C25.1537 17.9445 24.2255 17.9445 24.2255 17.9445L18.8626 17.9445C18.8626 17.9445 18.1407 17.9445 18.1407 17.3257C18.1407 16.7069 18.8626 16.7069 18.8626 16.7069L21.9566 16.7069C21.9566 16.7069 22.8848 16.707 22.8848 15.8819C22.8848 15.0569 21.9566 15.0568 21.9566 15.0568L15.975 15.0568C15.975 15.0568 15.253 15.0568 15.253 14.438C15.253 13.8193 15.975 13.8193 15.975 13.8193L19.0689 13.8193C19.0689 13.8193 19.9971 13.8193 19.9971 12.9942C19.9971 12.1692 19.0689 12.1691 19.0689 12.1691L13.0873 12.1691C13.0873 12.1691 12.3653 12.2076 12.3653 11.5504C12.3653 10.8932 13.0873 10.9316 13.0873 10.9316L16.3875 10.9316C16.3875 10.9316 17.1199 10.8285 17.1199 10.1065C17.1199 9.38461 16.3875 9.28146 16.3875 9.28146L9.78708 9.28146L8.85882 8.4564L7.93064 7.52822Z";

// Text bars, in writing order (row by row, left → right). All start hidden;
// the sequence writes them in frame by frame (see FRAMES).
const BARS = [
  { x: 17.7383, y: 9.28223, width: 5.77537, height: 1.65011 }, // 0
  { x: 24.1328, y: 9.28223, width: 3.71274, height: 1.65011 }, // 1
  { x: 28.4648, y: 9.28223, width: 1.65011, height: 1.65011 }, // 2
  { x: 20.6289, y: 12.1699, width: 5.56911, height: 1.65011 }, // 3
  { x: 26.8164, y: 12.1699, width: 3.30021, height: 1.65011 }, // 4
  { x: 23.5156, y: 15.0576, width: 4.33153, height: 1.65011 }, // 5
  { x: 28.4648, y: 15.0576, width: 1.65011, height: 1.65011 }, // 6
  { x: 25.7852, y: 17.9453, width: 4.33153, height: 1.65011 }, // 7
  { x: 28.4648, y: 20.833, width: 1.65011, height: 1.65011 }, // 8
];

// The animation opens on the bare orb (logo-start.svg) — no text — then
// morphs the path through logo-1 … logo-6, each step revealing the bar
// indices that frame introduces with a stagger, so the transcript writes
// itself out line by line.
const FRAMES = [
  { d: P1, reveal: [0, 1, 2] },
  { d: P2, reveal: [3, 4] },
  { d: P3, reveal: [5, 6] },
  { d: P4, reveal: [7] },
  { d: P5, reveal: [8] },
  { d: P6, reveal: [] as number[] },
];

// The bare orb. logo-start.svg (the frame the animation begins on) and
// logo-backgound.svg (the static backdrop) are the same shape — a plain
// wedge, no text — so one constant serves both: the morph path starts here
// AND a copy stays solid behind the animation so the mark never thins out
// mid-write or during the loop reset.
const ORB =
  "M7.93064 7.52822C4.71751 13.2958 5.42586 20.9233 10.3574 25.7823C15.2924 30.6448 22.9392 31.2545 28.6602 27.9483L27.1132 26.4013L26.7007 25.9888L12.3653 11.5504C12.3653 11.5504 9.99335 9.28146 9.78708 9.28146L8.85882 8.4564L7.93064 7.52822Z";

// Circle (constant anchor) — shared by every frame.
const RING = { cx: 20.9244, cy: 15.0572, r: 14.4341, strokeWidth: 1.24627 };
// Frame the viewBox on the ring so the mark renders centered (the ring's
// outer radius ≈ 15.06; a hair of margin around it).
const VIEWBOX = "4.924 -0.943 32 32";

const IDLE_TIMESCALE = 0.72;
const SPEAK_TIMESCALE = 2.1;

let registered = false;

export type MorphingLogoProps = {
  /** Rendered size in px (square). Default 146. */
  size?: number;
  /** Brand fill. Defaults to the NeuralMed indigo (design.md primary). */
  color?: string;
  /** Declarative tempo control. Talk cadence when true. */
  speaking?: boolean;
  /**
   * Run the morph loop. When false (the default) the mark renders its FIRST
   * frame and holds it — the bare orb of logo-start.svg — with no timeline,
   * no stagger and no breathing. Toggle it to start and stop the animation:
   * the launcher animates only on hover, the landing page runs it always.
   */
  startAnimation?: boolean;
  className?: string;
  /** Accessible label; omit for a decorative instance (aria-hidden). */
  title?: string;
} & Omit<React.SVGProps<SVGSVGElement>, "color">;

export function MorphingLogo({
  size = 146,
  color = "#4a6af6",
  speaking = false,
  startAnimation = false,
  className,
  title,
  ...rest
}: MorphingLogoProps) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const morphRef = React.useRef<SVGPathElement>(null);
  const barsRef = React.useRef<SVGGElement>(null);

  React.useEffect(() => {
    // Not started: leave the DOM exactly as rendered. The static markup below
    // already IS the first frame — the ring, the bare ORB, and every bar at
    // opacity 0 — so holding it takes no code, and GSAP is never touched.
    // Stopping is just as cheap: the cleanup below reverts the context, which
    // restores those same original attributes.
    if (!startAnimation) return;

    const svg = svgRef.current;
    const morph = morphRef.current;
    const barsGroup = barsRef.current;
    if (!svg || !morph || !barsGroup) return;

    if (!registered) {
      gsap.registerPlugin(MorphSVGPlugin);
      registered = true;
    }

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const barEls = Array.from(barsGroup.children) as SVGElement[];
    let observer: MutationObserver | undefined;

    const ctx = gsap.context(() => {
      if (reduced) {
        // No motion: rest on the finished transcript (logo-6) so the mark
        // still reads as the complete brand shape.
        gsap.set(morph, { morphSVG: P6 });
        gsap.set(barEls, { scale: 1, opacity: 1 });
        return;
      }

      // Open on the bare orb (logo-start): the morph path holds ORB (its SSR
      // value) and every text bar waits to be written.
      gsap.set(barEls, { scale: 0, opacity: 0, transformOrigin: "50% 50%" });

      const tl = gsap.timeline({
        repeat: -1,
        defaults: { ease: "power2.inOut" },
      });

      // Write out the transcript, frame by frame (logo-1 → … → logo-6).
      FRAMES.forEach((frame) => {
        tl.to(morph, { duration: 0.42, morphSVG: frame.d });
        if (frame.reveal.length) {
          tl.to(
            frame.reveal.map((i) => barEls[i]),
            {
              duration: 0.26,
              scale: 1,
              opacity: 1,
              stagger: 0.08,
              ease: "back.out(1.7)",
            },
            "<", // in step with the ink reaching that line
          );
        }
      });

      tl.to({}, { duration: 0.8 }); // hold on the full mark

      // Clear all text and collapse to the bare orb, then rewrite (a live-
      // transcription loop that begins each pass on logo-start).
      tl.to(barEls, {
        duration: 0.3,
        scale: 0,
        opacity: 0,
        stagger: { each: 0.04, from: "end" },
        ease: "power2.in",
      }).to(morph, { duration: 0.55, morphSVG: ORB }, "<").to(
        {},
        { duration: 0.45 },
      );

      tl.timeScale(IDLE_TIMESCALE);

      // Subtle breathing so the mark is alive at rest — self-contained.
      gsap.to(svg, {
        scale: 1.03,
        duration: 2.7,
        ease: "sine.inOut",
        yoyo: true,
        repeat: -1,
        transformOrigin: "50% 50%",
      });

      // Tempo follows the `speaking` signal from either source: the prop
      // (declarative) or a `data-speaking="1"` attribute on the root
      // (imperative). The observer keeps them in sync without React state.
      const applyTempo = (on: boolean) => {
        gsap.to(tl, {
          timeScale: on ? SPEAK_TIMESCALE : IDLE_TIMESCALE,
          duration: 0.4,
          ease: "power2.out",
        });
      };
      const isSpeaking = () =>
        speaking || svg.getAttribute("data-speaking") === "1";
      applyTempo(isSpeaking());

      observer = new MutationObserver(() => applyTempo(isSpeaking()));
      observer.observe(svg, {
        attributes: true,
        attributeFilter: ["data-speaking"],
      });
    }, svg);

    return () => {
      observer?.disconnect();
      // Reverts every property GSAP touched, which puts the path back to ORB
      // and the bars back to hidden — i.e. straight back to the first frame.
      ctx.revert();
    };
    // `speaking` is mirrored to the attribute below so the timeline is not
    // rebuilt on every toggle; `startAnimation` builds and tears it down.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAnimation]);

  // Declarative tempo changes without tearing down the timeline.
  React.useEffect(() => {
    svgRef.current?.setAttribute("data-speaking", speaking ? "1" : "0");
  }, [speaking]);

  return (
    <svg
      ref={svgRef}
      viewBox={VIEWBOX}
      width={size}
      height={size}
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      data-morphing-logo
      data-speaking="0"
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {/* Background layer — the static orb (logo-backgound.svg): the ring and
          resting wedge, always solid. Everything below draws above it. */}
      <circle
        cx={RING.cx}
        cy={RING.cy}
        r={RING.r}
        fill="none"
        stroke={color}
        strokeWidth={RING.strokeWidth}
      />
      <path d={ORB} fill={color} />
      {/* Animation layer — the growing "ink" (opens on the bare orb) and the
          transcript bars, above the backdrop. Every bar stays hidden until
          the sequence writes it in. */}
      <path ref={morphRef} d={ORB} fill={color} />
      <g ref={barsRef}>
        {BARS.map((b) => (
          <rect
            key={`${b.x}-${b.y}`}
            x={b.x}
            y={b.y}
            width={b.width}
            height={b.height}
            rx={b.height / 2}
            fill={color}
            style={{ opacity: 0 }}
          />
        ))}
      </g>
    </svg>
  );
}
