"use client";

import * as React from "react";
import { gsap } from "gsap";

import { MorphingLogo } from "@/components/brand/morphing-logo";
import { BiT } from "@/components/features/landing/primitives";

import { blankText, ChunkedText, writeOn } from "./chunked-text";
import { SETTLE, SMALL, TRAVEL, useIllustrationLoop } from "./use-illustration-loop";

// Assistant «Întreabă-mă» (section 03): you ask, by voice or text; the
// assistant looks in your practice (today's agenda, the record on screen, the
// patient list) and streams the answer. Three questions, each lighting the one
// source and the exact row that holds the answer: the 3 p.m. patient, "this
// patient's" allergies (screenPatient.ts), and two patients sharing a name,
// both shown (tools.read.ts namesakes). The markup is the finished frame of the
// first question, which is also the reduced-motion view.

type SrcKey = "agenda" | "fisa" | "pacienti";
type Box = { x: number; y: number; w: number; h: number };
type Layout = {
  w: number;
  h: number;
  q: Box;
  orb: { x: number; y: number };
  search: { x: number; y: number; anchor: "start" | "end" } | null;
  sources: Record<SrcKey, Box & { barX: number; head: { ro: string; en: string } }>;
  rows: { head: number; first: number; pitch: number };
  answer: Box;
  lines: Record<"q" | SrcKey, string> & { a: string };
};

const ROWS: Record<SrcKey, { ro: string; en: string; bar: number }[]> = {
  agenda: [
    { ro: "14:00", en: "2 PM", bar: 1 },
    { ro: "15:00", en: "3 PM", bar: 1 },
    { ro: "16:00", en: "4 PM", bar: 0.72 },
  ],
  fisa: [
    { ro: "ALERGII", en: "ALLERGIES", bar: 1 },
    { ro: "MEDICAȚIE", en: "MEDICATION", bar: 0.8 },
    { ro: "ANALIZE", en: "LABS", bar: 0.9 },
  ],
  pacienti: [
    { ro: "POPESCU M.", en: "POPESCU M.", bar: 1 },
    { ro: "POPESCU A.", en: "POPESCU A.", bar: 0.78 },
    { ro: "IONESCU M.", en: "IONESCU M.", bar: 0.9 },
  ],
};

// One beat per question: how it is asked, where the answer is, what I write.
const BEATS: {
  mode: "voice" | "type";
  src: SrcKey;
  rows: number[];
  q: { ro: string; en: string };
  title: { ro: string; en: string };
  sub: { ro: string; en: string };
}[] = [
  {
    mode: "voice",
    src: "agenda",
    rows: [1],
    q: { ro: "Cine e pacientul de la 15:00?", en: "Who’s my 3 p.m.?" },
    title: { ro: "15:00 — Elena Marinescu", en: "3 p.m. — Elena Marinescu" },
    sub: { ro: "CONTROL HTA · PROGRAMARE CONFIRMATĂ", en: "HTN FOLLOW-UP · APPOINTMENT CONFIRMED" },
  },
  {
    mode: "type",
    src: "fisa",
    rows: [0],
    q: { ro: "Ce alergii are acest pacient?", en: "Any allergies for this patient?" },
    title: { ro: "Alergii: penicilină", en: "Allergies: penicillin" },
    sub: { ro: "DIN FIȘA DE PE ECRAN", en: "FROM THE RECORD ON SCREEN" },
  },
  {
    mode: "voice",
    src: "pacienti",
    rows: [0, 1],
    q: { ro: "A confirmat doamna Popescu?", en: "Did Mrs. Popescu confirm?" },
    title: { ro: "Două paciente Popescu", en: "Two patients named Popescu" },
    sub: { ro: "MARIA SAU ANA? VI LE ARĂT PE AMÂNDOUĂ", en: "MARIA OR ANA? I SHOW YOU BOTH" },
  },
];
const BEAT = 4; // seconds per question

const rowBase = (l: Layout, s: Box, i: number) => s.y + l.rows.head + l.rows.first + i * l.rows.pitch;

// Desktop / tablet: question and answer on the left, the practice's sources on the right.
const WIDE: Layout = {
  w: 520,
  h: 330,
  q: { x: 10, y: 28, w: 300, h: 46 },
  orb: { x: 160, y: 158 },
  search: { x: 118, y: 161, anchor: "end" },
  sources: {
    agenda: { x: 340, y: 20, w: 170, h: 92, barX: 46, head: { ro: "AGENDA · AZI", en: "SCHEDULE · TODAY" } },
    fisa: { x: 340, y: 124, w: 170, h: 92, barX: 74, head: { ro: "FIȘA · PE ECRAN", en: "RECORD · ON SCREEN" } },
    pacienti: { x: 340, y: 228, w: 170, h: 92, barX: 80, head: { ro: "PACIENȚI", en: "PATIENTS" } },
  },
  rows: { head: 22, first: 20, pitch: 21 },
  answer: { x: 10, y: 228, w: 260, h: 92 },
  lines: {
    q: "M160 74 L160 128",
    a: "M160 188 L160 228",
    agenda: "M190 158 C270 158 270 66 340 66",
    fisa: "M190 158 C270 158 270 170 340 170",
    pacienti: "M190 158 C290 158 290 274 340 274",
  },
};
// Phones: the assistant on the left, its three sources stacked beside it.
const TALL: Layout = {
  w: 300,
  h: 420,
  q: { x: 0, y: 24, w: 300, h: 44 },
  orb: { x: 30, y: 201 },
  search: null,
  sources: {
    agenda: { x: 76, y: 88, w: 224, h: 70, barX: 46, head: { ro: "AGENDA · AZI", en: "SCHEDULE · TODAY" } },
    fisa: { x: 76, y: 166, w: 224, h: 70, barX: 74, head: { ro: "FIȘA · PE ECRAN", en: "RECORD · ON SCREEN" } },
    pacienti: { x: 76, y: 244, w: 224, h: 70, barX: 80, head: { ro: "PACIENȚI", en: "PATIENTS" } },
  },
  rows: { head: 18, first: 15, pitch: 16 },
  answer: { x: 0, y: 330, w: 300, h: 88 },
  lines: {
    q: "M30 68 L30 171",
    a: "M30 231 L30 330",
    agenda: "M54 183 C66 160 62 123 76 123",
    fisa: "M60 201 L76 201",
    pacienti: "M54 219 C66 242 62 279 76 279",
  },
};

const SRC_KEYS: SrcKey[] = ["agenda", "fisa", "pacienti"];
const Q_TEXT = { fontFamily: "var(--font-geist-mono)", fontSize: "11px", whiteSpace: "pre" } as const;
const LABEL = { ...SMALL, fontSize: "9px" } as const;
const ROW = { ...LABEL, letterSpacing: 0 } as const;

function build(svg: SVGSVGElement) {
  const q = gsap.utils.selector(svg);
  const one = (sel: string) => svg.querySelector<SVGElement>(sel)!;
  const pk = one("[data-pk]");
  const line = (name: string) => svg.querySelector<SVGPathElement>(`[data-line="${name}"]`);

  const reset = () => {
    gsap.set(q("[data-q], [data-a], [data-hit], [data-lit], [data-mode='type'], [data-pk]"), { opacity: 0 });
    gsap.set(one("[data-mode='voice']"), { opacity: 1 });
    q("[data-q], [data-a]").forEach(blankText);
  };
  reset();

  // Entrance: the sources settle, the assistant appears, the lines reach out
  // from it, then the question bar and the answer card.
  const entrance = gsap.timeline({ defaults: { ease: SETTLE } });
  entrance
    .from(q("[data-src]"), { x: 8, opacity: 0, duration: 0.6, stagger: 0.1 })
    .from(one("[data-orb]"), { scale: 0.85, opacity: 0, transformOrigin: "50% 50%", duration: 0.6 }, 0.15)
    .from(q("[data-stream]"), { opacity: 0, duration: 0.5, stagger: 0.08 }, 0.35)
    .from(q("[data-frame]"), { y: 6, opacity: 0, duration: 0.55, stagger: 0.12 }, 0.45);

  // A packet runs along a line: in, to a source, back, out to the answer.
  const travel = (tl: gsap.core.Timeline, name: string, at: number, dur: number, reverse = false) => {
    const path = line(name);
    if (!path) return;
    tl.to(pk, { opacity: 1, duration: 0.08 }, at)
      .to(
        pk,
        {
          motionPath: { path, align: path, alignOrigin: [0.5, 0.5], ...(reverse ? { start: 1, end: 0 } : {}) },
          duration: dur,
          ease: TRAVEL,
        },
        at,
      )
      .to(pk, { opacity: 0, duration: 0.08 }, at + dur - 0.04);
  };

  const loop = gsap.timeline({ repeat: -1, onRepeat: reset });
  // The orb breathes the whole cycle; its ring pulses when it searches.
  loop.to(one("[data-orb]"), {
    scale: 1.04,
    transformOrigin: "50% 50%",
    duration: BEAT / 2,
    ease: "sine.inOut",
    yoyo: true,
    repeat: BEATS.length * 2 - 1,
  }, 0);
  BEATS.forEach((b, i) => {
    const t = i * BEAT;
    const qEl = one(`[data-q="${i}"]`);
    const aEl = one(`[data-a="${i}"]`);
    const hit = one(`[data-hit="${i}"]`);
    const lit = one(`[data-lit="${b.src}"]`);
    // 1. You ask: spoken (the bars move, words arrive) or typed (letter by letter).
    loop
      .to(one(`[data-mode="${b.mode}"]`), { opacity: 1, duration: 0.25 }, t)
      .to(one(`[data-mode="${b.mode === "voice" ? "type" : "voice"}"]`), { opacity: 0, duration: 0.25 }, t)
      .set(qEl, { opacity: 1 }, t);
    writeOn(loop, qEl, t + 0.05, b.mode === "voice" ? 0.13 : 0.026);
    if (b.mode === "voice") {
      loop.to(
        q("[data-mode='voice'] rect"),
        { scaleY: 0.35, transformOrigin: "50% 50%", duration: 0.2, ease: "sine.inOut", stagger: { each: 0.05, repeat: 3, yoyo: true } },
        t,
      );
    }
    // 2. I search the one place that holds the answer.
    travel(loop, "q", t + 0.85, 0.4);
    loop
      .fromTo(one("[data-ring]"), { scale: 0.85, opacity: 0.9 }, { scale: 1.3, opacity: 0, transformOrigin: "50% 50%", duration: 0.8, ease: "power2.out" }, t + 1.2)
      .to(lit, { opacity: 1, duration: 0.3 }, t + 1.25);
    travel(loop, b.src, t + 1.25, 0.5);
    loop.fromTo(hit, { opacity: 0, scaleX: 0.96, transformOrigin: "0% 50%" }, { opacity: 1, scaleX: 1, duration: 0.3, ease: SETTLE }, t + 1.75);
    // 3. I bring it back and write the answer as it comes.
    travel(loop, b.src, t + 1.95, 0.45, true);
    travel(loop, "a", t + 2.4, 0.3);
    loop.set(aEl, { opacity: 1 }, t + 2.65);
    writeOn(loop, aEl, t + 2.7, 0.07);
    // Clear for the next question.
    loop.to([qEl, aEl, hit, lit], { opacity: 0, duration: 0.25 }, t + BEAT - 0.3);
  });
  loop.set({}, {}, BEATS.length * BEAT);
  return { entrance, loop };
}

function Source({ k, l }: { k: SrcKey; l: Layout }) {
  const s = l.sources[k];
  const barMax = s.w - s.barX - 10;
  return (
    <g data-src={k}>
      <rect x={s.x} y={s.y} width={s.w} height={s.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
      <rect x={s.x} y={s.y} width={s.w} height={l.rows.head} fill="var(--lp-ink)" />
      <text x={s.x + 10} y={s.y + l.rows.head / 2 + 3.5} style={LABEL} fill="var(--lp-bg)">
        <BiT {...s.head} />
      </text>
      {ROWS[k].map((r, i) => {
        const y = rowBase(l, s, i);
        return (
          <g key={i}>
            <text x={s.x + 9} y={y} style={ROW} fill="var(--lp-muted)">
              <BiT ro={r.ro} en={r.en} />
            </text>
            <rect x={s.x + s.barX} y={y - 5.5} width={barMax * r.bar} height={5} fill="var(--lp-panel)" />
          </g>
        );
      })}
    </g>
  );
}

// The rows that hold beat `i`'s answer, lit.
function Hit({ i, l }: { i: number; l: Layout }) {
  const k = BEATS[i].src;
  const s = l.sources[k];
  const barMax = s.w - s.barX - 10;
  return (
    <g data-hit={i} opacity={i === 0 ? 1 : 0}>
      {BEATS[i].rows.map((r) => {
        const y = rowBase(l, s, r);
        return (
          <g key={r}>
            <rect x={s.x + 4} y={y - 12} width={s.w - 8} height={16.5} fill="var(--lp-surface)" stroke="var(--lp-primary)" strokeWidth={1} />
            <text x={s.x + 9} y={y} style={ROW} fill="var(--lp-primary)">
              <BiT ro={ROWS[k][r].ro} en={ROWS[k][r].en} />
            </text>
            <rect x={s.x + s.barX} y={y - 5.5} width={barMax * ROWS[k][r].bar} height={5} fill="var(--lp-primary)" />
          </g>
        );
      })}
    </g>
  );
}

function Scene({ layout, className }: { layout: Layout; className: string }) {
  const ref = React.useRef<SVGSVGElement>(null);
  useIllustrationLoop(ref, build);
  const { q: qb, orb, answer: a, lines } = layout;
  const iconX = qb.x + 14;
  const midY = qb.y + qb.h / 2;

  return (
    <svg
      ref={ref}
      aria-hidden
      data-nm-loop
      data-nm-ask
      viewBox={`0 0 ${layout.w} ${layout.h}`}
      width="100%"
      className={`block overflow-visible ${className}`}
    >
      {/* Lines: the assistant between your question, its sources and its answer. */}
      <g fill="none" strokeWidth={1} strokeDasharray="3 4">
        <g data-stream="q" stroke="var(--lp-ink)">
          <path data-line="q" d={lines.q} />
          <path data-line="a" d={lines.a} />
        </g>
        {SRC_KEYS.map((k) => (
          <g key={k} data-stream={k} stroke="var(--nm-flow, var(--lp-hairline))" className="transition-[stroke] duration-300">
            <path data-line={k} d={lines[k]} />
          </g>
        ))}
        {SRC_KEYS.map((k) => (
          <path key={k} data-lit={k} d={lines[k]} stroke="var(--lp-primary)" opacity={k === "agenda" ? 1 : 0} />
        ))}
      </g>

      {/* Your question, spoken or typed. */}
      <text x={qb.x} y={qb.y - 9} style={LABEL} fill="var(--lp-muted)">
        <BiT ro="DVS. — SCRIS SAU CU VOCE" en="YOU — TEXT OR VOICE" />
      </text>
      <g data-frame>
        <rect x={qb.x} y={qb.y} width={qb.w} height={qb.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <g data-mode="voice" fill="var(--lp-primary)">
          {[8, 16, 22, 14, 9].map((h, i) => (
            <rect key={i} x={iconX - 1.5 + i * 6} y={midY - h / 2} width={3} height={h} />
          ))}
        </g>
        <g data-mode="type" opacity={0} fill="var(--lp-primary)">
          <rect x={iconX + 10} y={midY - 9} width={2} height={18} />
          <rect x={iconX + 6} y={midY - 9} width={10} height={1.5} />
          <rect x={iconX + 6} y={midY + 7.5} width={10} height={1.5} />
        </g>
        {BEATS.map((b, i) => (
          <text key={i} data-q={i} x={qb.x + 52} y={midY + 3.5} style={Q_TEXT} fill="var(--lp-ink)" opacity={i === 0 ? 1 : 0}>
            <ChunkedText {...b.q} by={b.mode === "voice" ? "word" : "char"} />
          </text>
        ))}
      </g>

      {/* The practice's own data: nothing outside your cabinet. */}
      {SRC_KEYS.map((k) => (
        <Source key={k} k={k} l={layout} />
      ))}
      {BEATS.map((_, i) => (
        <Hit key={i} i={i} l={layout} />
      ))}

      {/* The assistant: NeuralMed's own voice. */}
      <g data-orb>
        <circle data-ring cx={orb.x} cy={orb.y} r={30} fill="none" stroke="var(--lp-primary)" strokeWidth={1} opacity={0} />
        <circle cx={orb.x} cy={orb.y} r={30} fill="var(--lp-surface)" stroke="var(--lp-primary)" strokeWidth={1} strokeDasharray="2 3" strokeOpacity={0.6} />
        <MorphingLogo size={40} color="var(--lp-primary)" x={orb.x - 20} y={orb.y - 20} />
      </g>
      {layout.search && (
        <text x={layout.search.x} y={layout.search.y} style={LABEL} fill="var(--lp-muted)" textAnchor={layout.search.anchor}>
          <BiT ro="CAUT" en="SEARCHING" />
        </text>
      )}

      {/* My answer, written as it comes. */}
      <g data-frame>
        <rect x={a.x} y={a.y} width={a.w} height={a.h} fill="var(--lp-panel)" />
        <text x={a.x + 16} y={a.y + 21} style={LABEL} fill="var(--lp-muted)">
          <BiT ro="RĂSPUNSUL MEU — SE SCRIE ACUM" en="MY ANSWER — WRITING NOW" />
        </text>
      </g>
      {BEATS.map((b, i) => (
        <g key={i} data-a={i} opacity={i === 0 ? 1 : 0}>
          <text
            x={a.x + 16}
            y={a.y + 49}
            style={{ fontFamily: "var(--font-inter)", fontSize: "16px", fontWeight: 600, whiteSpace: "pre" }}
            fill="var(--lp-ink)"
          >
            <ChunkedText {...b.title} by="word" />
          </text>
          <text x={a.x + 16} y={a.y + 72} style={{ ...SMALL, fontSize: "9.5px", whiteSpace: "pre" }} fill="var(--lp-muted)">
            <ChunkedText {...b.sub} by="word" />
          </text>
        </g>
      ))}

      <rect data-pk x={0} y={0} width={7} height={7} fill="var(--lp-primary)" opacity={0} />
    </svg>
  );
}

export function AssistantAsk() {
  return (
    <>
      <Scene layout={WIDE} className="max-sm:hidden" />
      <Scene layout={TALL} className="sm:hidden" />
    </>
  );
}
