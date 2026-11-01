"use client";

import * as React from "react";
import { gsap } from "gsap";

import { BiT } from "@/components/features/landing/primitives";

import { MONO, QUOTE, SETTLE, SMALL, useIllustrationLoop } from "./use-illustration-loop";

// Scrib AI hero: "you talk to the patient, Scrib AI writes the draft". The
// visit is recorded; AFTER it ends (never "live") the transcript appears, the
// patient's name is redacted, each field of the practice's form is filled
// from a quoted sentence (with a confidence level) and the physician confirms
// it field by field until the note is confirmed. Claims: scrib.tsx header and
// docs/marketing/texte-landing.md §2. The markup is the finished frame.

type Box = { x: number; y: number; w: number; h: number };
type Layout = { w: number; h: number; visit: Box; draft: Box; connectors: boolean };

const WIDE: Layout = {
  w: 600,
  h: 372,
  visit: { x: 16, y: 16, w: 262, h: 340 },
  draft: { x: 330, y: 16, w: 252, h: 334 },
  connectors: true,
};
// Phones: the visit above the draft; numbered tags pair quotes with fields.
const TALL: Layout = {
  w: 340,
  h: 724,
  visit: { x: 8, y: 8, w: 324, h: 340 },
  draft: { x: 8, y: 372, w: 318, h: 334 },
  connectors: false,
};

const LINES: { who: "M" | "P"; ro: string; en: string; field?: number }[] = [
  { who: "M", ro: "Ce vă aduce azi?", en: "What brings you in today?" },
  { who: "P", ro: "Mă doare în piept când urc.", en: "My chest hurts on the stairs.", field: 0 },
  { who: "M", ro: "TA 150 pe 90, puls 84.", en: "BP 150 over 90, pulse 84.", field: 1 },
  { who: "M", ro: "Pare o angină de efort.", en: "Looks like exertional angina.", field: 2 },
  { who: "M", ro: "Facem un test de efort.", en: "We'll do a stress test.", field: 3 },
];
const FIELDS = [
  { ro: "ANAMNEZĂ", en: "HISTORY", vro: "Durere toracică la efort", ven: "Chest pain on exertion", conf: 3 },
  { ro: "EXAMEN", en: "EXAM", vro: "TA 150/90 mmHg, AV 84/min", ven: "BP 150/90 mmHg, HR 84/min", conf: 3 },
  { ro: "DIAGNOSTIC", en: "DIAGNOSIS", vro: "Angină de efort", ven: "Exertional angina", conf: 2, icd: true },
  { ro: "PLAN", en: "PLAN", vro: "Test de efort", ven: "Stress test", conf: 3 },
];
const BARS = [10, 18, 8, 22, 14, 20, 9, 16, 22, 12, 18, 7, 15, 21, 11, 17, 9, 13];

const lineY = (v: Box, i: number) => v.y + 128 + i * 32;
const fieldY = (d: Box, i: number) => d.y + 52 + i * 66; // label baseline

function build(svg: SVGSVGElement) {

  const all = (sel: string) => [...svg.querySelectorAll<SVGElement>(sel)];
  const at = (sel: string, i: number) => svg.querySelector<SVGElement>(`${sel}[data-i="${i}"]`)!;

  // Loop start: recording, nothing transcribed or drafted yet.
  const reset = () => {
    gsap.set(all("[data-line], [data-ended], [data-redact-label], [data-quote], [data-value], [data-conf], [data-solid], [data-done], [data-shadow]"), { opacity: 0 });
    gsap.set(all("[data-draft], [data-name], [data-head], [data-redact], [data-conn], [data-check]"), { opacity: 1 });
    gsap.set(all("[data-redact]"), { scaleX: 0, transformOrigin: "0% 50%" });
    gsap.set(all("[data-conn], [data-check]"), { drawSVG: "0%" });
    gsap.set(all("[data-bar]"), { scaleY: 1, transformOrigin: "50% 50%" });
    gsap.set(all("[data-rec]"), { opacity: 1 });
  };
  reset();

  const entrance = gsap.timeline({ defaults: { ease: SETTLE } });
  entrance
    .from(all("[data-visit]"), { y: 10, opacity: 0, duration: 0.7 })
    .from(all("[data-draft-card]"), { y: 10, opacity: 0, duration: 0.7 }, 0.15)
    .from(all("[data-bar]"), { scaleY: 0, duration: 0.5, stagger: 0.03 }, 0.3);

  const loop = gsap.timeline({ repeat: -1, onRepeat: reset });
  // 1. Recording: the dot blinks, the voice moves.
  loop
    .to(all("[data-rec]"), { opacity: 0.25, duration: 0.4, repeat: 3, yoyo: true, ease: "sine.inOut" }, 0)
    .to(all("[data-bar]"), { scaleY: 0.4, duration: 0.25, ease: "sine.inOut", stagger: { each: 0.04, repeat: 5, yoyo: true } }, 0)
    // 2. The visit ends: the voice settles, the transcript arrives line by line.
    .to(all("[data-bar]"), { scaleY: 0.18, duration: 0.5, ease: SETTLE }, 2.0)
    .to(all("[data-rec]"), { opacity: 0.2, duration: 0.4 }, 2.0)
    .to(all("[data-ended]"), { opacity: 1, duration: 0.4 }, 2.1)
    .fromTo(all("[data-line]"), { x: -6 }, { x: 0, opacity: 1, duration: 0.5, stagger: 0.12, ease: SETTLE }, 2.4)
    // 3. Identity data is removed before anything reaches the AI.
    .to(all("[data-redact]"), { scaleX: 1, duration: 0.45, ease: SETTLE }, 3.5)
    .to(all("[data-name]"), { opacity: 0, duration: 0.2 }, 3.75)
    .to(all("[data-redact-label]"), { opacity: 1, duration: 0.25 }, 3.85);
  // 4. Each field is written from its quote, as a draft with a confidence level.
  FIELDS.forEach((_, i) => {
    const t = 4.4 + i * 0.7;
    loop
      .to(at("[data-quote]", i), { opacity: 1, duration: 0.25 }, t)
      .to(svg.querySelectorAll(`[data-conn][data-i="${i}"]`), { drawSVG: "100%", duration: 0.5, ease: SETTLE }, t + 0.1)
      .fromTo(at("[data-value]", i), { x: -4 }, { x: 0, opacity: 1, duration: 0.35, ease: SETTLE }, t + 0.4)
      .to(at("[data-conf]", i), { opacity: 1, duration: 0.3 }, t + 0.45)
      .to(at("[data-quote]", i), { opacity: 0, duration: 0.4 }, t + 0.9);
  });
  // 5. The physician confirms field by field.
  FIELDS.forEach((_, i) => {
    const t = 7.6 + i * 0.45;
    loop
      .to(at("[data-draft]", i), { opacity: 0, duration: 0.25 }, t)
      .to(at("[data-solid]", i), { opacity: 1, duration: 0.25 }, t)
      .to(at("[data-check]", i), { drawSVG: "100%", duration: 0.3, ease: SETTLE }, t + 0.05);
  });
  // 6. The note is confirmed; then everything clears for the next visit.
  loop
    .to(all("[data-head]"), { opacity: 0, duration: 0.25 }, 9.6)
    .to(all("[data-done]"), { opacity: 1, duration: 0.25 }, 9.7)
    .fromTo(all("[data-shadow]"), { x: -6, y: -6 }, { x: 0, y: 0, opacity: 1, duration: 0.5, ease: SETTLE }, 9.7)
    .to(all("[data-line], [data-ended], [data-redact], [data-redact-label], [data-value], [data-conf], [data-conn], [data-solid], [data-check], [data-done], [data-shadow]"), { opacity: 0, duration: 0.5 }, 11.4)
    .set({}, {}, 12);
  return { entrance, loop };
}

function Lock({ x, y }: { x: number; y: number }) {
  return (
    <g fill="none" stroke="var(--lp-bg)" strokeWidth={1.3} transform={`translate(${x} ${y})`}>
      <rect x={0} y={4} width={11} height={9} />
      <path d="M2.5 4 v-3 a3 3 0 0 1 6 0 v3" />
    </g>
  );
}

function Scene({ layout, className }: { layout: Layout; className: string }) {
  const ref = React.useRef<SVGSVGElement>(null);
  useIllustrationLoop(ref, build);
  const { visit: v, draft: d } = layout;
  const boxW = d.w - 70;
  const nameLine = LINES.length; // the identity line comes last

  return (
    <svg
      ref={ref}
      aria-hidden
      data-nm-loop
      viewBox={`0 0 ${layout.w} ${layout.h}`}
      width="100%"
      className={`block overflow-visible ${className}`}
    >
      {/* The visit: recording, then the transcript. */}
      <g data-visit>
        <rect x={v.x} y={v.y} width={v.w} height={v.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <circle data-rec cx={v.x + 18} cy={v.y + 22} r={4} fill="var(--lp-primary)" opacity={0.2} />
        <text x={v.x + 28} y={v.y + 25} style={MONO} fill="var(--lp-ink)">
          <BiT ro="CONSULTAȚIE · 12:48" en="VISIT · 12:48" />
        </text>
        <g fill="var(--lp-primary)" transform={`translate(${v.x + 14} ${v.y + 53})`}>
          {BARS.map((h, i) => (
            <rect key={i} data-bar x={i * 7} y={-h / 2} width={3} height={h} />
          ))}
        </g>
        <text data-ended x={v.x + 146} y={v.y + 56} style={SMALL} fill="var(--lp-muted)">
          <BiT ro="VIZITA S-A ÎNCHEIAT" en="VISIT ENDED" />
        </text>
        <line x1={v.x} y1={v.y + 80} x2={v.x + v.w} y2={v.y + 80} stroke="var(--lp-hairline)" strokeWidth={1} />
        <text x={v.x + 14} y={v.y + 98} style={SMALL} fill="var(--lp-muted)">
          <BiT ro="TRANSCRIERE · RO" en="TRANSCRIPT · RO" />
        </text>
        {LINES.map((l, i) =>
          l.field === undefined ? null : (
            <rect key={`q${i}`} data-quote data-i={l.field} x={v.x + 10} y={lineY(v, i) - 12} width={v.w - 20} height={18} fill="var(--lp-primary)" opacity={0} fillOpacity={0.14} />
          ),
        )}
        {LINES.map((l, i) => (
          <g key={i} data-line>
            <text x={v.x + 14} y={lineY(v, i)} style={QUOTE} fill="var(--lp-muted)">{l.who}</text>
            <text x={v.x + 28} y={lineY(v, i)} style={QUOTE} fill="var(--lp-soft)">
              <BiT ro={l.ro} en={l.en} />
            </text>
            {!layout.connectors && l.field !== undefined && (
              <text x={v.x + v.w - 14} y={lineY(v, i)} style={SMALL} fill="var(--lp-primary)" textAnchor="end">
                {l.field + 1}
              </text>
            )}
          </g>
        ))}
        {/* The patient introduces themself; the name never reaches the AI. */}
        <g data-line>
          <text x={v.x + 14} y={lineY(v, nameLine)} style={QUOTE} fill="var(--lp-muted)">P</text>
          <text data-name x={v.x + 28} y={lineY(v, nameLine)} style={QUOTE} fill="var(--lp-soft)" opacity={0}>Ion Popescu</text>
          <text x={v.x + 88.5} y={lineY(v, nameLine)} style={QUOTE} fill="var(--lp-soft)">
            <BiT ro=", 58 de ani." en=", 58 years old." />
          </text>
        </g>
        <rect data-redact x={v.x + 26} y={lineY(v, nameLine) - 9} width={62} height={12} fill="var(--lp-ink)" />
        <text data-redact-label x={v.x + 57} y={lineY(v, nameLine)} style={SMALL} fill="var(--lp-bg)" textAnchor="middle">
          <BiT ro="PACIENT" en="PATIENT" />
        </text>
        <text x={v.x + 14} y={v.y + v.h - 16} style={SMALL} fill="var(--lp-muted)">
          <BiT ro="DATELE DE IDENTITATE SE SCOT" en="IDENTITY DATA IS REMOVED" />
        </text>
      </g>

      {/* Quote → field threads (wide layout). */}
      {layout.connectors && (
        <g fill="none" stroke="var(--lp-primary)" strokeWidth={1}>
          {LINES.map((l, i) => {
            if (l.field === undefined) return null;
            const y0 = lineY(v, i) - 3;
            const y1 = fieldY(d, l.field) + 17;
            const x0 = v.x + v.w - 6;
            const x1 = d.x;
            return (
              <path key={i} data-conn data-i={l.field} d={`M${x0} ${y0} C${x0 + 30} ${y0} ${x1 - 26} ${y1} ${x1} ${y1}`} />
            );
          })}
        </g>
      )}

      {/* The draft, on the practice's own form. */}
      <g data-draft-card>
        <rect data-shadow x={d.x + 6} y={d.y + 6} width={d.w} height={d.h} fill="var(--lp-primary)" />
        <rect x={d.x} y={d.y} width={d.w} height={d.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <rect x={d.x} y={d.y} width={d.w} height={30} fill="var(--lp-ink)" />
        <text data-head x={d.x + 14} y={d.y + 19} style={MONO} fill="var(--lp-bg)" opacity={0}>
          <BiT ro="SCHIȚA NOTEI · FORMULARUL DVS." en="DRAFT NOTE · YOUR FORM" />
        </text>
        <g data-done>
          <text x={d.x + 14} y={d.y + 19} style={MONO} fill="var(--lp-bg)">
            <BiT ro="NOTA CONFIRMATĂ" en="NOTE CONFIRMED" />
          </text>
          <Lock x={d.x + d.w - 26} y={d.y + 8} />
        </g>
        {FIELDS.map((f, i) => {
          const y = fieldY(d, i);
          const bx = d.x + 14;
          return (
            <g key={i}>
              <text x={bx} y={y} style={SMALL} fill="var(--lp-muted)">
                {!layout.connectors && <tspan fill="var(--lp-primary)">{i + 1} </tspan>}
                <BiT ro={f.ro} en={f.en} />
              </text>
              <g data-conf data-i={i}>
                {[0, 1, 2].map((k) => (
                  <rect key={k} x={bx + boxW - 19 + k * 7} y={y - 6} width={5} height={5} fill={k < f.conf ? "var(--lp-primary)" : "var(--lp-hairline)"} />
                ))}
              </g>
              <rect data-draft data-i={i} x={bx} y={y + 6} width={boxW} height={22} fill="none" stroke="var(--lp-primary)" strokeWidth={1} strokeDasharray="3 3" opacity={0} />
              <rect data-solid data-i={i} x={bx} y={y + 6} width={boxW} height={22} fill="none" stroke="var(--lp-ink)" strokeWidth={1} />
              <g data-value data-i={i}>
                <text x={bx + 8} y={y + 21} style={QUOTE} fill="var(--lp-ink)">
                  <BiT ro={f.vro} en={f.ven} />
                </text>
                {f.icd && (
                  <g>
                    <rect x={bx + boxW - 70} y={y + 10} width={64} height={14} fill="var(--lp-panel)" />
                    <text x={bx + boxW - 38} y={y + 20} style={SMALL} fill="var(--lp-ink)" textAnchor="middle">ICD-10 ▾</text>
                  </g>
                )}
              </g>
              <rect x={d.x + d.w - 34} y={y + 10} width={14} height={14} fill="none" stroke="var(--lp-ink)" strokeWidth={1} />
              <path data-check data-i={i} d={`M${d.x + d.w - 31} ${y + 17} l3 3 6 -7`} fill="none" stroke="var(--lp-primary)" strokeWidth={1.6} />
            </g>
          );
        })}
        <text x={d.x + 14} y={d.y + d.h - 16} style={SMALL} fill="var(--lp-muted)">
          <BiT ro="CONFIRMAȚI CÂMP CU CÂMP" en="YOU CONFIRM FIELD BY FIELD" />
        </text>
      </g>
    </svg>
  );
}

export function ScribDraft() {
  return (
    <>
      <Scene layout={WIDE} className="max-sm:hidden" />
      <Scene layout={TALL} className="sm:hidden" />
    </>
  );
}
