"use client";

import * as React from "react";
import { gsap } from "gsap";

import { MorphingLogo } from "@/components/brand/morphing-logo";
import { BiT } from "@/components/features/landing/primitives";

import { MONO, QUOTE, SETTLE, SMALL, TRAVEL, useIllustrationLoop } from "./use-illustration-loop";

// Reception hero: "no missed call, no forgotten appointment". Row 1: the
// practice phone rings (~10 s, DEFAULT_NO_ANSWER_SECONDS), nobody answers, the
// call moves to the AI reception, which books in Romanian (doctor, a free slot,
// the e-mail spelled back, "Shall I confirm?") and the booking lands in the
// agenda tagged TELEFON. Row 2: the reminder e-mail 24 h before, with Confirm /
// Move / Cancel; the patient confirms. Claims: docs/marketing/texte-landing.md
// §4. The markup is the finished frame.

type Pt = { x: number; y: number };
type Box = Pt & { w: number; h: number };
type Layout = {
  w: number;
  h: number;
  label1: Pt;
  label2: Pt;
  divider: { y: number; x1: number; x2: number };
  phone: Pt; // centre of the 44×44 phone box
  ringInfo: Pt & { anchor: "start" | "middle"; barW: number };
  ai: Box;
  chips: { x: number; y: number; w: number };
  agenda: Box & { header: { ro: string; en: string }; slotX: number; slotW: number };
  mail: Box;
  lines: { call: string; book: string; mail: string };
};

const WIDE: Layout = {
  w: 600,
  h: 372,
  label1: { x: 20, y: 30 },
  label2: { x: 20, y: 268 },
  divider: { y: 246, x1: 20, x2: 580 },
  phone: { x: 84, y: 92 },
  ringInfo: { x: 84, y: 134, anchor: "middle", barW: 76 },
  ai: { x: 252, y: 62, w: 140, h: 60 },
  chips: { x: 252, y: 134, w: 140 },
  agenda: { x: 478, y: 62, w: 104, h: 106, header: { ro: "JOI · DR. IONESCU", en: "THU · DR. IONESCU" }, slotX: 516, slotW: 58 },
  mail: { x: 180, y: 262, w: 240, h: 96 },
  lines: {
    call: "M120 92 C170 92 200 92 252 92",
    book: "M392 92 C430 92 446 133.5 478 133.5",
    mail: "M530 168 C530 220 470 246 420 262",
  },
};
// Phones: the call runs top to bottom, the agenda beside the AI's replies.
const TALL: Layout = {
  w: 340,
  h: 452,
  label1: { x: 16, y: 22 },
  label2: { x: 16, y: 330 },
  divider: { y: 308, x1: 16, x2: 324 },
  phone: { x: 46, y: 66 },
  ringInfo: { x: 102, y: 60, anchor: "start", barW: 120 },
  ai: { x: 24, y: 132, w: 196, h: 52 },
  chips: { x: 24, y: 198, w: 196 },
  agenda: { x: 236, y: 198, w: 96, h: 96, header: { ro: "JOI · 18:00", en: "THU · 6 PM" }, slotX: 274, slotW: 52 },
  mail: { x: 24, y: 344, w: 292, h: 96 },
  lines: {
    call: "M46 88 L46 132",
    book: "M220 158 C262 158 284 172 284 198",
    mail: "M284 294 C284 322 300 330 300 344",
  },
};

const SAYS = [
  { ro: "Dr. Ionescu, după 17?", en: "Dr. Ionescu, after 5?", style: "caller" },
  { ro: "Joi la 18:00 e liber.", en: "Thursday 6 pm is free.", style: "ai" },
  { ro: "i · o · n · @ …", en: "i · o · n · @ …", style: "ai" },
  { ro: "Confirmați? — Da.", en: "Confirm? — Yes.", style: "yes" },
] as const;
const TIMES = ["16:00", "17:00", "18:00", "19:00"];

function build(svg: SVGSVGElement) {
  const all = (sel: string) => [...svg.querySelectorAll<SVGElement>(sel)];
  const one = (sel: string) => svg.querySelector<SVGElement>(sel)!;
  const path = (name: string) => svg.querySelector<SVGPathElement>(`[data-line="${name}"]`)!;
  const along = (name: string) => ({ path: path(name), align: path(name), alignOrigin: [0.5, 0.5] as [number, number] });

  const reset = () => {
    gsap.set(all("[data-ring], [data-missed], [data-say], [data-pk], [data-slot-label], [data-ok-on]"), { opacity: 0 });
    gsap.set(one("[data-count]"), { scaleX: 1, transformOrigin: "0% 50%" });
    gsap.set(one("[data-slot]"), { scaleX: 0, opacity: 1, transformOrigin: "0% 50%" });
    gsap.set(one("[data-mail]"), { opacity: 0.18, y: 6 });
  };
  reset();

  const entrance = gsap.timeline({ defaults: { ease: SETTLE } });
  entrance
    .from(all("[data-node]"), { y: 8, opacity: 0, duration: 0.6, stagger: 0.12 })
    .from(all("[data-line]"), { opacity: 0, duration: 0.5, stagger: 0.1 }, 0.3);

  const loop = gsap.timeline({ repeat: -1, onRepeat: reset });
  // 1. The practice phone rings for ~10 s; nobody answers.
  loop
    .to(one("[data-count]"), { scaleX: 0, duration: 2.1, ease: "none" }, 0)
    .to(all("[data-ring]"), { opacity: 1, duration: 0.35, stagger: 0.15, repeat: 3, yoyo: true, ease: "sine.inOut" }, 0)
    .to(one("[data-missed]"), { opacity: 1, duration: 0.3 }, 2.1)
    // 2. The call moves to the AI reception, which books in Romanian.
    .to(one('[data-pk="call"]'), { opacity: 1, duration: 0.1 }, 2.2)
    .to(one('[data-pk="call"]'), { motionPath: along("call"), duration: 0.8, ease: TRAVEL }, 2.2)
    .to(one('[data-pk="call"]'), { opacity: 0, duration: 0.15 }, 2.95);
  SAYS.forEach((_, i) => {
    loop.fromTo(svg.querySelector(`[data-say="${i}"]`), { y: 4 }, { y: 0, opacity: 1, duration: 0.4, ease: SETTLE }, 3.2 + i * 0.7);
  });
  // 3. The booking lands in the agenda, tagged with its source.
  loop
    .to(one('[data-pk="book"]'), { opacity: 1, duration: 0.1 }, 6.1)
    .to(one('[data-pk="book"]'), { motionPath: along("book"), duration: 0.7, ease: TRAVEL }, 6.1)
    .to(one('[data-pk="book"]'), { opacity: 0, duration: 0.15 }, 6.75)
    .to(one("[data-slot]"), { scaleX: 1, duration: 0.5, ease: SETTLE }, 6.8)
    .to(one("[data-slot-label]"), { opacity: 1, duration: 0.25 }, 7.1)
    // 4. The e-mail: confirmation, then the reminder 24 h before; the patient confirms.
    .to(one('[data-pk="mail"]'), { opacity: 1, duration: 0.1 }, 7.5)
    .to(one('[data-pk="mail"]'), { motionPath: along("mail"), duration: 0.7, ease: TRAVEL }, 7.5)
    .to(one('[data-pk="mail"]'), { opacity: 0, duration: 0.15 }, 8.15)
    .to(one("[data-mail]"), { opacity: 1, y: 0, duration: 0.5, ease: SETTLE }, 8.1)
    .to(one("[data-ok-on]"), { opacity: 1, duration: 0.25 }, 9.4)
    // Clear for the next call.
    .to(all("[data-missed], [data-say], [data-slot], [data-slot-label], [data-ok-on]"), { opacity: 0, duration: 0.5 }, 11.3)
    .to(one("[data-mail]"), { opacity: 0.18, duration: 0.5 }, 11.3)
    .set({}, {}, 12);
  return { entrance, loop };
}

function Scene({ layout, className }: { layout: Layout; className: string }) {
  const ref = React.useRef<SVGSVGElement>(null);
  useIllustrationLoop(ref, build);
  const { phone: ph, ringInfo: ri, ai, chips, agenda: ag, mail: m } = layout;
  const rowH = (ag.h - 30) / TIMES.length;
  const slotY = (i: number) => ag.y + 30 + i * rowH;
  const btn = [
    { ro: "CONFIRM", en: "CONFIRM", w: 64 },
    { ro: "MUT", en: "MOVE", w: 54 },
    { ro: "ANULEZ", en: "CANCEL", w: 70 },
  ];

  return (
    <svg ref={ref} aria-hidden data-nm-loop viewBox={`0 0 ${layout.w} ${layout.h}`} width="100%" className={`block overflow-visible ${className}`}>
      <text x={layout.label1.x} y={layout.label1.y} style={SMALL} fill="var(--lp-muted)">
        <BiT ro="1 · APELUL" en="1 · THE CALL" />
      </text>

      {/* Lines between the steps. */}
      <g fill="none" stroke="var(--lp-ink)" strokeWidth={1} strokeDasharray="3 4">
        <path data-line="call" d={layout.lines.call} />
        <path data-line="book" d={layout.lines.book} />
        <path data-line="mail" d={layout.lines.mail} />
      </g>

      {/* The practice phone: rings ~10 s, then the call is not answered. */}
      <g data-node>
        <rect x={ph.x - 22} y={ph.y - 22} width={44} height={44} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <path
          d={`M${ph.x - 9} ${ph.y - 10} c0 10 8 20 18 20 l3 -5 -6 -4 -3 3 c-4 -2 -6 -5 -8 -8 l3 -3 -4 -6z`}
          fill="none"
          stroke="var(--lp-ink)"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        <g fill="none" stroke="var(--lp-primary)" strokeWidth={1.5}>
          <path data-ring d={`M${ph.x + 26} ${ph.y - 12} a14 14 0 0 1 0 24`} />
          <path data-ring d={`M${ph.x + 32} ${ph.y - 18} a22 22 0 0 1 0 36`} />
        </g>
        <text x={ri.x} y={ri.y} style={MONO} fill="var(--lp-ink)" textAnchor={ri.anchor}>
          <BiT ro="CABINETUL" en="THE PRACTICE" />
        </text>
        {(() => {
          const bx = ri.anchor === "middle" ? ri.x - ri.barW / 2 : ri.x;
          return (
            <>
              <rect x={bx} y={ri.y + 10} width={ri.barW} height={4} fill="var(--lp-panel)" />
              <rect data-count x={bx} y={ri.y + 10} width={ri.barW} height={4} fill="var(--lp-ink)" />
            </>
          );
        })()}
        <text x={ri.x} y={ri.y + 28} style={SMALL} fill="var(--lp-muted)" textAnchor={ri.anchor}>
          <BiT ro="SUNĂ ~10 S" en="RINGS ~10 S" />
        </text>
        <text data-missed x={ri.x} y={ri.y + 42} style={SMALL} fill="var(--lp-primary)" textAnchor={ri.anchor}>
          <BiT ro="NEPRELUAT →" en="NOT ANSWERED →" />
        </text>
      </g>

      {/* The AI reception, NeuralMed's own voice, in Romanian. */}
      <g data-node>
        <rect x={ai.x} y={ai.y} width={ai.w} height={ai.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <MorphingLogo size={28} color="var(--lp-primary)" x={ai.x + 12} y={ai.y + ai.h / 2 - 14} />
        <text x={ai.x + 48} y={ai.y + ai.h / 2 - 3} style={MONO} fill="var(--lp-ink)">
          <BiT ro="RECEPȚIA AI" en="AI RECEPTION" />
        </text>
        <text x={ai.x + 48} y={ai.y + ai.h / 2 + 11} style={SMALL} fill="var(--lp-muted)">
          <BiT ro="ÎN ROMÂNĂ" en="IN ROMANIAN" />
        </text>
      </g>
      {SAYS.map((s, i) => {
        const y = chips.y + i * 24;
        return (
          <g key={i} data-say={i}>
            <rect
              x={chips.x}
              y={y}
              width={chips.w}
              height={18}
              fill={s.style === "caller" ? "var(--lp-panel)" : s.style === "yes" ? "var(--lp-primary)" : "var(--lp-surface)"}
              stroke={s.style === "ai" ? "var(--lp-ink)" : "none"}
              strokeWidth={1}
            />
            <text x={chips.x + 8} y={y + 12.5} style={QUOTE} fill={s.style === "yes" ? "#fff" : "var(--lp-ink)"}>
              <BiT ro={s.ro} en={s.en} />
            </text>
          </g>
        );
      })}

      {/* The agenda: the booking lands at 18:00, tagged with its source. */}
      <g data-node>
        <rect x={ag.x} y={ag.y} width={ag.w} height={ag.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <rect x={ag.x} y={ag.y} width={ag.w} height={22} fill="var(--lp-ink)" />
        <text x={ag.x + ag.w / 2} y={ag.y + 14.5} style={SMALL} fill="var(--lp-bg)" textAnchor="middle">
          <BiT ro={ag.header.ro} en={ag.header.en} />
        </text>
        {TIMES.map((t, i) => (
          <g key={t}>
            <text x={ag.x + 7} y={slotY(i) + 8.5} style={SMALL} fill="var(--lp-muted)">{t}</text>
            {(i === 0 || i === 3) && <rect x={ag.slotX} y={slotY(i)} width={ag.slotW} height={11} fill="var(--lp-panel)" />}
          </g>
        ))}
        <rect data-slot x={ag.slotX} y={slotY(2)} width={ag.slotW} height={11} fill="var(--lp-primary)" />
        <text data-slot-label x={ag.slotX + ag.slotW / 2} y={slotY(2) + 8.5} style={{ ...SMALL, letterSpacing: 0 }} fill="#fff" textAnchor="middle">
          <BiT ro="TELEFON" en="PHONE" />
        </text>
      </g>

      <line x1={layout.divider.x1} y1={layout.divider.y} x2={layout.divider.x2} y2={layout.divider.y} stroke="var(--lp-hairline)" strokeWidth={1} />
      <text x={layout.label2.x} y={layout.label2.y} style={SMALL} fill="var(--lp-muted)">
        <BiT ro="2 · E-MAILUL" en="2 · THE E-MAIL" />
      </text>

      {/* The reminder, 24 h before: Confirm / Move / Cancel. */}
      <g data-mail>
        <rect x={m.x} y={m.y} width={m.w} height={m.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <text x={m.x + 14} y={m.y + 28} style={SMALL} fill="var(--lp-muted)">
          <BiT ro="MEMENTO · CU 24 H ÎNAINTE" en="REMINDER · 24 H BEFORE" />
        </text>
        <text x={m.x + 14} y={m.y + 44} style={QUOTE} fill="var(--lp-ink)">
          <BiT ro="Joi, 18:00 · Dr. Ionescu" en="Thu, 6 pm · Dr. Ionescu" />
        </text>
        {btn.map((b, i) => {
          const bx = m.x + 14 + btn.slice(0, i).reduce((a, c) => a + c.w + 6, 0);
          const by = m.y + 58;
          return (
            <g key={b.ro}>
              <rect x={bx} y={by} width={b.w} height={22} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1} />
              <text x={bx + b.w / 2} y={by + 14} style={SMALL} fill="var(--lp-ink)" textAnchor="middle">
                <BiT ro={b.ro} en={b.en} />
              </text>
              {i === 0 && (
                <g data-ok-on>
                  <rect x={bx} y={by} width={b.w} height={22} fill="var(--lp-primary)" stroke="var(--lp-primary)" strokeWidth={1} />
                  <text x={bx + b.w / 2} y={by + 14} style={SMALL} fill="#fff" textAnchor="middle">
                    <BiT ro={b.ro} en={b.en} />
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </g>

      {(["call", "book", "mail"] as const).map((k) => (
        <rect key={k} data-pk={k} x={0} y={0} width={7} height={7} fill="var(--lp-primary)" opacity={0} />
      ))}
    </svg>
  );
}

export function ReceptionCall() {
  return (
    <>
      <Scene layout={WIDE} className="max-sm:hidden" />
      <Scene layout={TALL} className="sm:hidden" />
    </>
  );
}
