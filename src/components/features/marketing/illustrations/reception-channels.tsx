"use client";

import * as React from "react";
import { gsap } from "gsap";

import { BiT } from "@/components/features/landing/primitives";

import { MONO, SETTLE, SMALL, TRAVEL, useIllustrationLoop } from "./use-illustration-loop";

// Reception «Canale»: four ways in, one agenda, and every booking keeps its
// source (src/features/schedule/channels.ts). One by one each channel sends a
// booking along its line; it lands in the week tagged with where it came from.
// Then the agenda's e-mail goes out as "Your practice (via NeuralMed)"
// (patient-email.ts). The markup is the finished frame.

type Layout = {
  w: number;
  h: number;
  channels: { x: number; y: number; w: number; h: number; label: "mono" | "small" }[];
  agenda: { x: number; y: number; w: number; h: number };
  slots: { col: number; row: number }[]; // where each channel's booking lands
  busy: { col: number; row: number }[];
  lines: string[]; // channel → agenda edge
  mailLine: string;
  sender: { x: number; y: number; w: number };
};

const CHANNELS = [
  { ro: "TELEFON · AI", en: "PHONE · AI", tro: "TELEFON", ten: "PHONE", style: "phone" },
  { ro: "RECEPȚIE", en: "FRONT DESK", tro: "RECEPȚIE", ten: "DESK", style: "desk" },
  { ro: "APLICAȚIE", en: "PATIENT APP", tro: "APLICAȚIE", ten: "APP", style: "app" },
  { ro: "VENIT DIRECT", en: "WALK-IN", tro: "DIRECT", ten: "WALK-IN", style: "walkin" },
] as const;
const DAYS = [
  { ro: "LUN", en: "MON" },
  { ro: "MAR", en: "TUE" },
  { ro: "MIE", en: "WED" },
  { ro: "JOI", en: "THU" },
];
const ROW_H = 28;

const WIDE: Layout = {
  w: 600,
  h: 320,
  channels: [0, 1, 2, 3].map((i) => ({ x: 20, y: 38 + i * 62, w: 130, h: 36, label: "mono" as const })),
  agenda: { x: 300, y: 30, w: 280, h: 222 },
  slots: [
    { col: 0, row: 0 },
    { col: 1, row: 1 },
    { col: 2, row: 2 },
    { col: 3, row: 4 },
  ],
  busy: [
    { col: 0, row: 3 },
    { col: 1, row: 0 },
    { col: 2, row: 3 },
    { col: 3, row: 1 },
    { col: 0, row: 5 },
  ],
  lines: [
    "M150 56 C230 56 250 92 300 92",
    "M150 118 C230 118 250 120 300 120",
    "M150 180 C230 180 250 148 300 148",
    "M150 242 C230 242 250 204 300 204",
  ],
  mailLine: "M430 252 C430 280 400 293 370 293",
  sender: { x: 120, y: 280, w: 250 },
};
// Phones: the four channels in a row above the agenda.
const TALL: Layout = {
  w: 340,
  h: 344,
  channels: [0, 1, 2, 3].map((i) => ({ x: 8 + i * 82, y: 8, w: 78, h: 30, label: "small" as const })),
  agenda: { x: 8, y: 80, w: 324, h: 206 },
  slots: [
    { col: 0, row: 0 },
    { col: 1, row: 1 },
    { col: 2, row: 2 },
    { col: 3, row: 4 },
  ],
  busy: [
    { col: 0, row: 3 },
    { col: 1, row: 0 },
    { col: 2, row: 3 },
    { col: 3, row: 1 },
  ],
  lines: [0, 1, 2, 3].map((i) => `M${8 + i * 82 + 39} 38 L${8 + i * 82 + 39} 80`),
  mailLine: "M170 286 L170 310",
  sender: { x: 8, y: 310, w: 324 },
};

function build(svg: SVGSVGElement) {
  const all = (sel: string) => [...svg.querySelectorAll<SVGElement>(sel)];
  const one = (sel: string) => svg.querySelector<SVGElement>(sel)!;
  const path = (sel: string) => svg.querySelector<SVGPathElement>(sel)!;

  const reset = () => {
    gsap.set(all("[data-booking], [data-on], [data-pk]"), { opacity: 0 });
    gsap.set(all("[data-booking]"), { scale: 0.85, transformOrigin: "50% 50%" });
    gsap.set(one("[data-sender]"), { opacity: 0.2 });
  };
  reset();

  const entrance = gsap.timeline({ defaults: { ease: SETTLE } });
  entrance
    .from(one("[data-agenda]"), { y: 10, opacity: 0, duration: 0.7 })
    .from(all("[data-channel]"), { x: -8, opacity: 0, duration: 0.5, stagger: 0.1 }, 0.2)
    .from(all("[data-line]"), { opacity: 0, duration: 0.5, stagger: 0.1 }, 0.4);

  const loop = gsap.timeline({ repeat: -1, onRepeat: reset });
  CHANNELS.forEach((_, k) => {
    const t = 0.2 + k * 1.5;
    const line = path(`[data-line="${k}"]`);
    const pk = one(`[data-pk="${k}"]`);
    loop
      .to(one(`[data-on="${k}"]`), { opacity: 1, duration: 0.25 }, t)
      .to(pk, { opacity: 1, duration: 0.1 }, t + 0.1)
      .to(pk, { motionPath: { path: line, align: line, alignOrigin: [0.5, 0.5] }, duration: 0.8, ease: TRAVEL }, t + 0.1)
      .to(pk, { opacity: 0, duration: 0.12 }, t + 0.85)
      .to(one(`[data-booking="${k}"]`), { opacity: 1, scale: 1, duration: 0.4, ease: SETTLE }, t + 0.9)
      .to(one(`[data-on="${k}"]`), { opacity: 0, duration: 0.4 }, t + 1.1);
  });
  // The agenda e-mails the patient, signed by the practice.
  const mail = path("[data-mail-line]");
  loop
    .to(one('[data-pk="mail"]'), { opacity: 1, duration: 0.1 }, 6.5)
    .to(one('[data-pk="mail"]'), { motionPath: { path: mail, align: mail, alignOrigin: [0.5, 0.5] }, duration: 0.7, ease: TRAVEL }, 6.5)
    .to(one('[data-pk="mail"]'), { opacity: 0, duration: 0.12 }, 7.15)
    .to(one("[data-sender]"), { opacity: 1, duration: 0.4 }, 7.1)
    .to(all("[data-booking]"), { opacity: 0, duration: 0.5 }, 9.3)
    .to(one("[data-sender]"), { opacity: 0.2, duration: 0.5 }, 9.3)
    .set({}, {}, 10);
  return { entrance, loop };
}

function Booking({ k, x, y, w }: { k: number; x: number; y: number; w: number }) {
  const c = CHANNELS[k];
  const fill = c.style === "phone" ? "var(--lp-primary)" : c.style === "walkin" ? "var(--lp-ink)" : "var(--lp-surface)";
  const stroke = c.style === "desk" ? "var(--lp-ink)" : c.style === "app" ? "var(--lp-primary)" : "none";
  const text = c.style === "phone" ? "#fff" : c.style === "walkin" ? "var(--lp-bg)" : c.style === "app" ? "var(--lp-primary)" : "var(--lp-ink)";
  return (
    <g data-booking={k}>
      <rect x={x} y={y} width={w} height={18} fill={fill} stroke={stroke} strokeWidth={1} />
      <text x={x + w / 2} y={y + 12} style={{ ...SMALL, letterSpacing: 0 }} fill={text} textAnchor="middle">
        <BiT ro={c.tro} en={c.ten} />
      </text>
    </g>
  );
}

function Scene({ layout, className }: { layout: Layout; className: string }) {
  const ref = React.useRef<SVGSVGElement>(null);
  useIllustrationLoop(ref, build);
  const a = layout.agenda;
  const colW = a.w / DAYS.length;
  const cell = (col: number, row: number) => ({ x: a.x + col * colW + 6, y: a.y + 54 + row * ROW_H, w: colW - 12 });

  return (
    <svg ref={ref} aria-hidden data-nm-loop viewBox={`0 0 ${layout.w} ${layout.h}`} width="100%" className={`block overflow-visible ${className}`}>
      <g fill="none" stroke="var(--lp-ink)" strokeWidth={1} strokeDasharray="3 4">
        {layout.lines.map((d, k) => (
          <path key={k} data-line={k} d={d} />
        ))}
        <path data-mail-line d={layout.mailLine} />
      </g>

      {/* The four ways in. */}
      {layout.channels.map((ch, k) => (
        <g key={k} data-channel>
          <rect data-on={k} x={ch.x - 5} y={ch.y - 5} width={ch.w + 10} height={ch.h + 10} fill="none" stroke="var(--lp-primary)" strokeWidth={1} opacity={0} />
          <rect x={ch.x} y={ch.y} width={ch.w} height={ch.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
          <text
            x={ch.label === "mono" ? ch.x + 14 : ch.x + ch.w / 2}
            y={ch.y + ch.h / 2 + 3.5}
            style={ch.label === "mono" ? MONO : { ...SMALL, letterSpacing: 0 }}
            fill="var(--lp-ink)"
            textAnchor={ch.label === "mono" ? "start" : "middle"}
          >
            <BiT ro={CHANNELS[k].ro} en={CHANNELS[k].en} />
          </text>
        </g>
      ))}

      {/* One agenda: the week, every booking marked with its source. */}
      <g data-agenda>
        <rect x={a.x} y={a.y} width={a.w} height={a.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <rect x={a.x} y={a.y} width={a.w} height={24} fill="var(--lp-ink)" />
        <text x={a.x + 14} y={a.y + 16} style={SMALL} fill="var(--lp-bg)">
          <BiT ro="AGENDA CABINETULUI" en="PRACTICE AGENDA" />
        </text>
        {DAYS.map((d, i) => (
          <g key={d.ro}>
            <text x={a.x + i * colW + 16} y={a.y + 42} style={SMALL} fill="var(--lp-muted)">
              <BiT ro={d.ro} en={d.en} />
            </text>
            {i > 0 && <line x1={a.x + i * colW} y1={a.y + 30} x2={a.x + i * colW} y2={a.y + a.h} stroke="var(--lp-hairline)" strokeWidth={1} />}
          </g>
        ))}
        {layout.busy.map((b, i) => {
          const c = cell(b.col, b.row);
          return <rect key={i} x={c.x} y={c.y} width={c.w} height={18} fill="var(--lp-panel)" />;
        })}
        {layout.slots.map((s, k) => {
          const c = cell(s.col, s.row);
          return <Booking key={k} k={k} x={c.x} y={c.y} w={c.w} />;
        })}
      </g>

      {/* E-mails go out signed by the practice. */}
      <g data-sender>
        <rect x={layout.sender.x} y={layout.sender.y} width={layout.sender.w} height={26} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1} />
        <path
          d={`M${layout.sender.x + 8} ${layout.sender.y + 7} h16 v12 h-16z M${layout.sender.x + 8} ${layout.sender.y + 7} l8 6 8 -6`}
          fill="none"
          stroke="var(--lp-primary)"
          strokeWidth={1}
        />
        <text x={layout.sender.x + 32} y={layout.sender.y + 16.5} style={SMALL} fill="var(--lp-ink)">
          <BiT ro="DE LA: CABINETUL DVS. (PRIN NEURALMED)" en="FROM: YOUR PRACTICE (VIA NEURALMED)" />
        </text>
      </g>

      {[0, 1, 2, 3].map((k) => (
        <rect key={k} data-pk={k} x={0} y={0} width={7} height={7} fill="var(--lp-primary)" opacity={0} />
      ))}
      <rect data-pk="mail" x={0} y={0} width={7} height={7} fill="var(--lp-primary)" opacity={0} />
    </svg>
  );
}

export function ReceptionChannels() {
  return (
    <>
      <Scene layout={WIDE} className="max-sm:hidden" />
      <Scene layout={TALL} className="sm:hidden" />
    </>
  );
}
