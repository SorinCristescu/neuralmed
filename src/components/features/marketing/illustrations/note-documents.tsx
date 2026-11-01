"use client";

import * as React from "react";
import { gsap } from "gsap";

import { BiT } from "@/components/features/landing/primitives";

import { MONO, SETTLE, SMALL, TRAVEL, useIllustrationLoop } from "./use-illustration-loop";

// Scrib AI, section 04 «Ce produce»: the confirmed note is the source; each
// document is drafted from the part of the note it needs (the medical letter
// from the whole note, the prescription from the medication, the referral from
// diagnosis and plan, the patient summary from the plan). No CNAS documents:
// those are still in progress (scrib.tsx). The markup is the finished frame.

type Layout = {
  w: number;
  h: number;
  note: { x: number; y: number; w: number };
  docs: { x: number; w: number; y: number[] };
  line: (k: number, from: number, to: number) => string;
};

const NOTE_H = 262;
const ROWS = [
  { ro: "ANAMNEZĂ", en: "HISTORY" },
  { ro: "EXAMEN", en: "EXAM" },
  { ro: "MEDICAȚIE", en: "MEDICATION" },
  { ro: "DIAGNOSTIC", en: "DIAGNOSIS" },
  { ro: "PLAN", en: "PLAN" },
];
const rowY = (noteY: number, i: number) => noteY + 54 + i * 40; // label baseline

const DOCS = [
  { ro: "SCRISOARE MEDICALĂ", en: "MEDICAL LETTER", sro: "SCHIȚATĂ DIN NOTĂ", sen: "DRAFTED FROM THE NOTE", rows: [0, 4] },
  { ro: "REȚETĂ", en: "PRESCRIPTION", sro: "PDF · ANTETUL CABINETULUI", sen: "PDF · PRACTICE LETTERHEAD", rows: [2, 2], letterhead: true },
  { ro: "SCRISOARE DE TRIMITERE", en: "REFERRAL LETTER", sro: "SCHIȚATĂ DIN NOTĂ", sen: "DRAFTED FROM THE NOTE", rows: [3, 4] },
  { ro: "SUMAR PENTRU PACIENT", en: "PATIENT SUMMARY", sro: "ÎN APLICAȚIA LUI", sen: "IN THEIR APP", rows: [4, 4], phone: true },
] as const;
const DOC_H = 52;

const WIDE: Layout = {
  w: 600,
  h: 316,
  note: { x: 22, y: 26, w: 194 },
  docs: { x: 330, w: 240, y: [26, 96, 166, 236] },
  line: (k, from, to) => `M216 ${from} C266 ${from} 280 ${to} 330 ${to}`,
};
// Phones: the note above, the documents below on one spine.
const TALL: Layout = {
  w: 340,
  h: 568,
  note: { x: 8, y: 8, w: 318 },
  docs: { x: 40, w: 290, y: [300, 368, 436, 504] },
  line: (_k, _from, to) => `M20 ${8 + NOTE_H} V${to} H40`,
};

function build(svg: SVGSVGElement) {

  const all = (sel: string) => [...svg.querySelectorAll<SVGElement>(sel)];
  const at = (sel: string, k: number) => svg.querySelector<SVGElement>(`${sel}[data-k="${k}"]`)!;

  const reset = () => {
    gsap.set(all("[data-doc]"), { opacity: 0.22, x: -8 });
    gsap.set(all("[data-src], [data-pk]"), { opacity: 0 });
  };
  reset();

  const entrance = gsap.timeline({ defaults: { ease: SETTLE } });
  entrance
    .from(all("[data-note]"), { y: 10, opacity: 0, duration: 0.7 })
    .from(all("[data-line]"), { opacity: 0, duration: 0.6, stagger: 0.1 }, 0.35)
    .from(all("[data-doc-frame]"), { opacity: 0, duration: 0.5, stagger: 0.1 }, 0.5);

  const loop = gsap.timeline({ repeat: -1, onRepeat: reset });
  DOCS.forEach((_, k) => {
    const t = 0.3 + k * 2;
    const line = svg.querySelector<SVGPathElement>(`[data-line][data-k="${k}"]`)!;
    loop
      .to(at("[data-src]", k), { opacity: 1, duration: 0.3 }, t)
      .to(at("[data-pk]", k), { opacity: 1, duration: 0.15 }, t + 0.25)
      .to(
        at("[data-pk]", k),
        { motionPath: { path: line, align: line, alignOrigin: [0.5, 0.5] }, duration: 0.9, ease: TRAVEL },
        t + 0.25,
      )
      .to(at("[data-pk]", k), { opacity: 0, duration: 0.15 }, t + 1.1)
      .to(at("[data-doc]", k), { opacity: 1, x: 0, duration: 0.6, ease: SETTLE }, t + 1.1)
      .to(at("[data-src]", k), { opacity: 0, duration: 0.4 }, t + 1.4);
  });
  loop.to(all("[data-doc]"), { opacity: 0.22, x: -8, duration: 0.6, ease: "sine.inOut" }, 9.2).set({}, {}, 10);
  return { entrance, loop };
}

function Scene({ layout, className }: { layout: Layout; className: string }) {
  const ref = React.useRef<SVGSVGElement>(null);
  useIllustrationLoop(ref, build);
  const { note: n, docs } = layout;
  const barW = n.w - 30;

  return (
    <svg
      ref={ref}
      aria-hidden
      data-nm-loop
      viewBox={`0 0 ${layout.w} ${layout.h}`}
      width="100%"
      className={`block overflow-visible ${className}`}
    >
      {/* Lines from the part of the note each document is written from. */}
      <g fill="none" stroke="var(--lp-ink)" strokeWidth={1} strokeDasharray="3 4">
        {DOCS.map((doc, k) => {
          const from = rowY(n.y, doc.rows[0]) + 4;
          const to = docs.y[k] + DOC_H / 2;
          return <path key={k} data-line data-k={k} d={layout.line(k, from, to)} />;
        })}
      </g>

      {/* The confirmed note: locked, with the ICD-10 code you picked. */}
      <g data-note>
        <rect x={n.x + 6} y={n.y + 6} width={n.w} height={NOTE_H} fill="var(--lp-primary)" />
        <rect x={n.x} y={n.y} width={n.w} height={NOTE_H} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <rect x={n.x} y={n.y} width={n.w} height={30} fill="var(--lp-ink)" />
        <text x={n.x + 14} y={n.y + 19} style={MONO} fill="var(--lp-bg)">
          <BiT ro="NOTA CONFIRMATĂ" en="NOTE CONFIRMED" />
        </text>
        <g fill="none" stroke="var(--lp-bg)" strokeWidth={1.3} transform={`translate(${n.x + n.w - 25} ${n.y + 8})`}>
          <rect x={0} y={4} width={11} height={9} />
          <path d="M2.5 4 v-3 a3 3 0 0 1 6 0 v3" />
        </g>
        {DOCS.map((doc, k) => {
          const top = rowY(n.y, doc.rows[0]) - 13;
          const bottom = rowY(n.y, doc.rows[1]) + 17;
          return (
            <rect key={k} data-src data-k={k} x={n.x + 7} y={top} width={n.w - 14} height={bottom - top} fill="var(--lp-primary)" fillOpacity={0.14} opacity={0} />
          );
        })}
        {ROWS.map((r, i) => {
          const y = rowY(n.y, i);
          return (
            <g key={i}>
              <text x={n.x + 14} y={y} style={SMALL} fill="var(--lp-muted)">
                <BiT ro={r.ro} en={r.en} />
              </text>
              {i === 3 ? (
                <>
                  <rect x={n.x + 14} y={y + 6} width={barW - 60} height={5} fill="var(--lp-panel)" />
                  <rect x={n.x + 14 + barW - 50} y={y + 1} width={50} height={14} fill="var(--lp-ink)" />
                  <text x={n.x + 14 + barW - 25} y={y + 11} style={SMALL} fill="var(--lp-bg)" textAnchor="middle">I20.8</text>
                </>
              ) : (
                <>
                  <rect x={n.x + 14} y={y + 6} width={barW * (i === 1 ? 0.8 : 1)} height={5} fill="var(--lp-panel)" />
                  {i === 2 && <rect x={n.x + 14} y={y + 14} width={barW * 0.7} height={5} fill="var(--lp-panel)" />}
                </>
              )}
            </g>
          );
        })}
        <text x={n.x + 14} y={n.y + NOTE_H - 14} style={SMALL} fill="var(--lp-muted)">
          <BiT ro="BLOCATĂ · DOAR COMPLETĂRI" en="LOCKED · AMENDMENTS ONLY" />
        </text>
      </g>

      {/* The documents drafted from it. */}
      {DOCS.map((doc, k) => {
        const y = docs.y[k];
        const tx = docs.x + ("phone" in doc ? 46 : 14);
        return (
          <g key={k}>
            <rect data-doc-frame x={docs.x} y={y} width={docs.w} height={DOC_H} fill="none" stroke="var(--lp-hairline)" strokeWidth={1} strokeDasharray="3 3" />
            <g data-doc data-k={k}>
              <rect x={docs.x} y={y} width={docs.w} height={DOC_H} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
              {"letterhead" in doc && <rect x={docs.x} y={y} width={docs.w} height={6} fill="var(--lp-primary)" />}
              {"phone" in doc && (
                <g fill="none" stroke="var(--lp-primary)" strokeWidth={1.5}>
                  <rect x={docs.x + 14} y={y + 9} width={20} height={34} />
                  <path d={`M${docs.x + 21} ${y + 38} h6`} />
                </g>
              )}
              <text x={tx} y={y + 25} style={MONO} fill="var(--lp-ink)">
                <BiT ro={doc.ro} en={doc.en} />
              </text>
              <text x={tx} y={y + 40} style={SMALL} fill="var(--lp-muted)">
                <BiT ro={doc.sro} en={doc.sen} />
              </text>
            </g>
          </g>
        );
      })}

      {DOCS.map((_, k) => (
        <rect key={k} data-pk data-k={k} x={0} y={0} width={7} height={7} fill="var(--lp-primary)" opacity={0} />
      ))}
    </svg>
  );
}

export function NoteDocuments() {
  return (
    <>
      <Scene layout={WIDE} className="max-sm:hidden" />
      <Scene layout={TALL} className="sm:hidden" />
    </>
  );
}
