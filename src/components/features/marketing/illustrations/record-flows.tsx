"use client";

import * as React from "react";
import { gsap } from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";

import { MorphingLogo } from "@/components/brand/morphing-logo";
import { BiT } from "@/components/features/landing/primitives";

// «Ce face» (home, section 02): four parts, one patient record. Each part sends
// a packet along its line and fills the row it writes; the assistant reads
// (its packet leaves the record); Scrib's draft stops at a SCHIȚĂ gate until
// the physician confirms it. The markup is the static frame (every row
// written, the draft confirmed), which is also the reduced-motion view.
// Hovering a part's card (data-part on home.tsx) lights its stream via the
// --nm-flow rules in landing.css.

type Key = "scrib" | "asist" | "rec" | "pac";

type Layout = {
  w: number;
  h: number;
  record: { x: number; y: number };
  sources: Record<Key, { x: number; y: number; label: "above" | "below" }>;
  lines: Record<"scribIn" | "scribOut" | "asist" | "rec" | "pac", string>;
  gate: { x: number; y: number; label: [number, number, "start" | "middle"] };
};

const RECORD_W = 160;
const RECORD_H = 200;
const ROW_Y = [60, 95, 130, 165]; // bar tops, relative to the record
const ROWS: { key: Key; ro: string; en: string }[] = [
  { key: "scrib", ro: "NOTA CONSULTAȚIEI", en: "VISIT NOTE" },
  { key: "asist", ro: "MEDICAȚIE · ANALIZE", en: "MEDICATION · LABS" },
  { key: "rec", ro: "PROGRAMĂRI", en: "APPOINTMENTS" },
  { key: "pac", ro: "FORMULARE", en: "FORMS" },
];
const SOURCES: Record<Key, { ro: string; en: string }> = {
  scrib: { ro: "SCRIB AI", en: "AI SCRIBE" },
  asist: { ro: "ASISTENT", en: "ASSISTANT" },
  rec: { ro: "RECEPȚIA AI", en: "AI RECEPTION" },
  pac: { ro: "PACIENȚI", en: "PATIENTS" },
};

// Desktop / tablet: sources left and right of the record.
const WIDE: Layout = {
  w: 600,
  h: 316,
  record: { x: 220, y: 58 },
  sources: {
    scrib: { x: 82, y: 104, label: "below" },
    asist: { x: 82, y: 236, label: "below" },
    rec: { x: 518, y: 104, label: "below" },
    pac: { x: 518, y: 236, label: "below" },
  },
  lines: {
    scribIn: "M104 104 C128 104 138 112 162 112",
    scribOut: "M162 112 C188 112 194 120.5 220 120.5",
    asist: "M104 236 C162 236 166 155.5 220 155.5",
    rec: "M496 104 C438 104 434 190.5 380 190.5",
    pac: "M496 236 C452 236 446 225.5 380 225.5",
  },
  gate: { x: 162, y: 112, label: [162, 95, "middle"] },
};

// Phones: sources above and below, so the labels stay legible.
const TALL: Layout = {
  w: 340,
  h: 470,
  record: { x: 90, y: 135 },
  sources: {
    scrib: { x: 60, y: 62, label: "above" },
    asist: { x: 60, y: 408, label: "below" },
    rec: { x: 280, y: 62, label: "above" },
    pac: { x: 280, y: 408, label: "below" },
  },
  lines: {
    scribIn: "M60 84 C60 96 60 104 60 112",
    scribOut: "M60 112 C60 165 66 197.5 90 197.5",
    asist: "M60 386 C60 300 66 232.5 90 232.5",
    rec: "M280 84 C280 200 274 267.5 250 267.5",
    pac: "M280 386 C280 330 274 302.5 250 302.5",
  },
  gate: { x: 60, y: 112, label: [73, 115, "start"] },
};

const MONO = { fontFamily: "var(--font-geist-mono)", fontSize: "9.5px", letterSpacing: ".05em" } as const;
const SMALL = { ...MONO, fontSize: "8.5px" } as const;
const INK = "var(--nm-flow, var(--lp-ink))";
// cubic-bezier(0.22, 1, 0.36, 1) ≈ expo-like settle; the site's reveals use power3.out.
const SETTLE = "power3.out";
const TRAVEL = "power2.inOut"; // cubic-bezier(0.65, 0, 0.35, 1)

function SourceIcon({ k }: { k: Key }) {
  const s = { fill: "none", stroke: "var(--lp-primary)", strokeWidth: 1.5, strokeLinejoin: "round" as const };
  switch (k) {
    case "scrib":
      // The voice pulse; it moves only while Scrib sends to the visit note.
      return (
        <g data-wave fill="var(--lp-primary)">
          {[8, 16, 22, 14, 9].map((h, i) => (
            <rect key={i} x={-11.5 + i * 5} y={-h / 2} width={3} height={h} />
          ))}
        </g>
      );
    case "asist":
      // The assistant is NeuralMed's own voice: the brand orb at rest.
      return <MorphingLogo size={28} color="var(--lp-primary)" x={-14} y={-14} />;
    case "rec":
      return <path {...s} d="M-9 -10 c0 10 8 20 18 20 l3 -5 -6 -4 -3 3 c-4 -2 -6 -5 -8 -8 l3 -3 -4 -6z" />;
    case "pac":
      return (
        <g {...s}>
          <rect x={-7} y={-12.5} width={14} height={25} />
          <path d="M-2 8.5 h4" />
        </g>
      );
  }
}

function Flows({ layout, className }: { layout: Layout; className: string }) {
  const ref = React.useRef<SVGSVGElement>(null);
  const maskId = `nm-flows-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { record: r, sources, lines, gate } = layout;
  const pathFor = (k: Key) => (k === "scrib" ? [lines.scribIn, lines.scribOut] : [lines[k]]);

  React.useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.registerPlugin(DrawSVGPlugin, MotionPathPlugin);

    let visible = false;
    let entered = false;
    const ctx = gsap.context(() => {
      const q = gsap.utils.selector(svg);
      const one = (sel: string) => svg.querySelector<SVGElement>(sel)!;
      const fill = (k: Key) => one(`[data-fill="${k}"]`);
      const ring = (k: Key) => one(`[data-ring="${k}"]`);
      const packet = (k: Key) => one(`[data-pk="${k}"]`);
      const line = (name: string) => svg.querySelector<SVGPathElement>(`[data-line="${name}"]`)!;
      const along = (name: string, reverse = false) => ({
        path: line(name),
        align: line(name),
        alignOrigin: [0.5, 0.5] as [number, number],
        ...(reverse ? { start: 1, end: 0 } : {}),
      });

      // The loop starts from an empty record (the read-only row stays known).
      gsap.set([fill("scrib"), fill("rec"), fill("pac")], { scaleX: 0, transformOrigin: "0% 50%" });
      gsap.set(q("[data-pk], [data-ring], [data-sweep], [data-gate-on]"), { opacity: 0 });
      gsap.set(one("[data-check]"), { drawSVG: "0%" });
      gsap.set(one("[data-gate-idle]"), { opacity: 1 });

      // Entrance: the record settles, the lines draw out from it toward each
      // part, then the parts and the gate appear.
      const entrance = gsap.timeline({ paused: true, defaults: { ease: SETTLE } });
      entrance
        .from(q("[data-record]"), { y: 10, opacity: 0, duration: 0.7 })
        .from(q("[data-row]"), { opacity: 0, x: -6, duration: 0.5, stagger: 0.09 }, 0.25)
        .from(q("[data-mask]"), { drawSVG: "100% 100%", duration: 0.9, ease: "power2.out", stagger: 0.12 }, 0.35)
        .from(q("[data-src]"), { opacity: 0, y: 6, duration: 0.6, stagger: 0.1 }, 0.6)
        .from(q("[data-gate]"), { opacity: 0, duration: 0.5 }, 1.0);

      // One 10 s cycle: Scrib's draft waits at the gate until you confirm it,
      // the assistant reads the chart, reception books, the patient fills a form.
      const loop = gsap.timeline({ paused: true, repeat: -1, delay: 0.3 });
      const write = (k: "rec" | "pac", at: number) => {
        loop
          .to(ring(k), { opacity: 1, duration: 0.3 }, at)
          .to(packet(k), { opacity: 1, duration: 0.15 }, at + 0.1)
          .to(packet(k), { motionPath: along(k), duration: 1.1, ease: TRAVEL }, at + 0.1)
          .to(packet(k), { opacity: 0, duration: 0.15 }, at + 1.1)
          .to(fill(k), { scaleX: 1, duration: 0.7, ease: SETTLE }, at + 1.1)
          .to(ring(k), { opacity: 0, duration: 0.5 }, at + 1.3);
      };
      // Scrib sends (its pulse moves only now); the draft stops at the gate,
      // the packet steps aside while the check is drawn, then the confirmed
      // note enters the record.
      loop
        .to(ring("scrib"), { opacity: 1, duration: 0.3 }, 0.2)
        .to(
          q("[data-wave] rect"),
          {
            scaleY: 0.35,
            transformOrigin: "50% 50%",
            duration: 0.25,
            ease: "sine.inOut",
            stagger: { each: 0.06, repeat: 3, yoyo: true },
          },
          0.2,
        )
        .to(packet("scrib"), { opacity: 1, duration: 0.15 }, 0.3)
        .to(packet("scrib"), { motionPath: along("scribIn"), duration: 0.8, ease: TRAVEL }, 0.3)
        .to(one("[data-gate-idle]"), { opacity: 0, duration: 0.3 }, 1.0)
        .to(ring("scrib"), { opacity: 0, duration: 0.5 }, 1.2)
        .to(packet("scrib"), { opacity: 0, scale: 0.6, transformOrigin: "50% 50%", duration: 0.2 }, 1.5)
        .to(one("[data-check]"), { drawSVG: "100%", duration: 0.35, ease: SETTLE }, 1.65)
        .to(one("[data-gate-wait]"), { opacity: 0, duration: 0.2 }, 1.65)
        .to(one("[data-gate-on]"), { opacity: 1, duration: 0.2 }, 1.75)
        .to(packet("scrib"), { opacity: 1, scale: 1, duration: 0.2 }, 2.1)
        .to(packet("scrib"), { motionPath: along("scribOut"), duration: 0.6, ease: TRAVEL }, 2.1)
        .to(packet("scrib"), { opacity: 0, duration: 0.15 }, 2.6)
        .to(fill("scrib"), { scaleX: 1, duration: 0.7, ease: SETTLE }, 2.65);
      // The assistant reads: a highlight sweeps the row, then the answer leaves.
      loop
        .fromTo(one("[data-sweep]"), { x: 0, opacity: 0 }, { keyframes: { opacity: [0, 1, 1, 0] }, x: 108, duration: 0.8, ease: "sine.inOut" }, 3.3)
        .to(packet("asist"), { opacity: 1, duration: 0.15 }, 4.0)
        .to(packet("asist"), { motionPath: along("asist", true), duration: 1.1, ease: TRAVEL }, 4.0)
        .to(packet("asist"), { opacity: 0, duration: 0.15 }, 5.0)
        .to(ring("asist"), { opacity: 1, duration: 0.3 }, 5.0)
        .to(ring("asist"), { opacity: 0, duration: 0.5 }, 5.6);
      write("rec", 5.5);
      write("pac", 7.2);
      // Reset quietly for the next cycle.
      loop
        .to([fill("scrib"), fill("rec"), fill("pac")], { opacity: 0, duration: 0.5 }, 9.4)
        .to(one("[data-gate-on]"), { opacity: 0, duration: 0.3 }, 9.4)
        .to(one("[data-gate-wait]"), { opacity: 1, duration: 0.3 }, 9.6)
        .to(one("[data-gate-idle]"), { opacity: 1, duration: 0.4 }, 9.4)
        .to(one("[data-check]"), { drawSVG: "0%", duration: 0.3 }, 9.4)
        .set([fill("scrib"), fill("rec"), fill("pac")], { scaleX: 0, opacity: 1 }, 10);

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
    return () => ctx.revert();
  }, []);

  return (
    <svg
      ref={ref}
      aria-hidden
      viewBox={`0 0 ${layout.w} ${layout.h}`}
      width="100%"
      className={`block overflow-visible ${className}`}
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={layout.w} height={layout.h}>
          {/* Drawn from the record outward, so the dashed lines appear to grow out of it. */}
          {[lines.scribOut, lines.scribIn, lines.asist, lines.rec, lines.pac].map((d) => (
            <path key={d} d={d} data-mask fill="none" stroke="#fff" strokeWidth={4} />
          ))}
        </mask>
      </defs>

      {/* Lines: one dashed hairline per part. */}
      <g mask={`url(#${maskId})`} fill="none" strokeWidth={1} strokeDasharray="3 4">
        {(Object.keys(SOURCES) as Key[]).map((k) => (
          <g key={k} data-stream={k} stroke={INK} className="transition-[stroke] duration-300">
            {pathFor(k).map((d, i) => (
              <path key={d} d={d} data-line={k === "scrib" ? (i === 0 ? "scribIn" : "scribOut") : k} />
            ))}
          </g>
        ))}
      </g>

      {/* The four parts. */}
      {(Object.keys(SOURCES) as Key[]).map((k) => {
        const s = sources[k];
        const labelY = s.label === "below" ? s.y + 40 : s.y - 32;
        return (
          <g key={k} data-src data-stream={k}>
            <rect
              data-ring={k}
              x={s.x - 28}
              y={s.y - 28}
              width={56}
              height={56}
              fill="none"
              stroke="var(--lp-primary)"
              strokeWidth={1}
              opacity={0}
            />
            <rect
              x={s.x - 22}
              y={s.y - 22}
              width={44}
              height={44}
              fill="var(--lp-surface)"
              stroke={INK}
              strokeWidth={1.5}
              className="transition-[stroke] duration-300"
            />
            <g transform={`translate(${s.x} ${s.y})`}>
              <SourceIcon k={k} />
            </g>
            <text x={s.x} y={labelY} style={MONO} fill="var(--lp-ink)" textAnchor="middle">
              <BiT {...SOURCES[k]} />
            </text>
          </g>
        );
      })}

      {/* The gate: Scrib's note is a draft until you confirm it. */}
      <g data-gate>
        <rect
          data-gate-box
          x={gate.x - 8}
          y={gate.y - 8}
          width={16}
          height={16}
          fill="var(--lp-surface)"
          stroke="var(--lp-primary)"
          strokeWidth={1}
          strokeDasharray="2 2"
        />
        {/* Idle outline over the lit one; the loop cross-fades them (opacity only). */}
        <rect
          data-gate-idle
          x={gate.x - 8}
          y={gate.y - 8}
          width={16}
          height={16}
          fill="none"
          stroke="var(--lp-hairline)"
          strokeWidth={1}
          strokeDasharray="2 2"
          opacity={0}
        />
        <path
          data-check
          d={`M${gate.x - 4.5} ${gate.y} l3 3 6 -6.5`}
          fill="none"
          stroke="var(--lp-primary)"
          strokeWidth={1.5}
        />
        <text data-gate-wait x={gate.label[0]} y={gate.label[1]} style={SMALL} fill="var(--lp-muted)" textAnchor={gate.label[2]}>
          <BiT ro="SCHIȚĂ" en="DRAFT" />
        </text>
        <text data-gate-on x={gate.label[0]} y={gate.label[1]} style={SMALL} fill="var(--lp-primary)" textAnchor={gate.label[2]} opacity={0}>
          <BiT ro="CONFIRMI" en="YOU CONFIRM" />
        </text>
      </g>

      {/* The record: one sheet, one row per kind of thing the parts write. */}
      <g data-record>
        <rect x={r.x + 6} y={r.y + 6} width={RECORD_W} height={RECORD_H} fill="var(--lp-primary)" />
        <rect x={r.x} y={r.y} width={RECORD_W} height={RECORD_H} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <rect x={r.x} y={r.y} width={RECORD_W} height={30} fill="var(--lp-ink)" />
        <text x={r.x + RECORD_W / 2} y={r.y + 19} style={MONO} fill="var(--lp-bg)" textAnchor="middle">
          <BiT ro="FIȘA PACIENTULUI" en="PATIENT RECORD" />
        </text>
        {ROWS.map((row, i) => {
          const y = r.y + ROW_Y[i];
          return (
            <g key={row.key} data-row>
              <text x={r.x + 14} y={y - 6} style={SMALL} fill="var(--lp-muted)">
                <BiT ro={row.ro} en={row.en} />
              </text>
              <rect x={r.x + 14} y={y} width={132} height={5} fill="var(--lp-panel)" />
              <rect
                data-fill={row.key}
                x={r.x + 14}
                y={y}
                width={132}
                height={5}
                fill={row.key === "asist" ? "var(--lp-muted)" : "var(--lp-primary)"}
                opacity={row.key === "asist" ? 0.45 : 1}
              />
              {row.key === "asist" && (
                <rect data-sweep x={r.x + 14} y={y - 1} width={24} height={7} fill="var(--lp-primary)" opacity={0} />
              )}
            </g>
          );
        })}
      </g>

      {/* Packets travel above everything. */}
      {(Object.keys(SOURCES) as Key[]).map((k) => (
        <rect key={k} data-pk={k} x={0} y={0} width={7} height={7} fill="var(--lp-primary)" opacity={0} />
      ))}
    </svg>
  );
}

export function RecordFlows() {
  return (
    <>
      <Flows layout={WIDE} className="max-sm:hidden" />
      <Flows layout={TALL} className="sm:hidden" />
    </>
  );
}
