import * as React from "react";

import { BiT } from "@/components/features/landing/primitives";

// Marketing-page diagrams in the landing's house style (landing/diagrams.tsx):
// --lp-* colours only, 1.5 structural strokes, 1 hairlines, mono uppercase
// labels in source, data-draw / data-pop / data-grow hooks for motion.

const MONO = {
  fontFamily: "var(--font-geist-mono)",
  fontSize: "9.5px",
  letterSpacing: ".05em",
} as const;

// Scrib: a voice waveform on the left becomes structured note lines on the
// right — the "speech → text" story of the mark itself.
export function WaveToDocDiagram() {
  const bars = [8, 22, 40, 28, 52, 34, 60, 26, 44, 18, 30, 12];
  return (
    <svg aria-hidden viewBox="0 0 560 300" width="100%" className="block">
      <g transform="translate(40 150)">
        {bars.map((h, i) => (
          <rect
            key={i}
            x={i * 14}
            y={-h / 2}
            width={6}
            height={h}
            fill="var(--lp-primary)"
            data-grow
          />
        ))}
      </g>
      <text x={40} y={215} style={MONO} fill="var(--lp-muted)" data-pop>
        <BiT ro="CONSULTAȚIE · AUDIO" en="VISIT · AUDIO" />
      </text>
      <path
        d="M225 150 C 260 150, 260 150, 300 150"
        stroke="var(--lp-ink)"
        strokeWidth={1.5}
        fill="none"
        data-draw
      />
      <polygon points="300,145 310,150 300,155" fill="var(--lp-ink)" data-pop />
      <rect x={330} y={60} width={190} height={180} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} data-draw />
      <text x={345} y={85} style={MONO} fill="var(--lp-ink)" data-pop>
        <BiT ro="NOTĂ DE CONSULTAȚIE" en="VISIT NOTE" />
      </text>
      {[
        ["ANAMNEZĂ", "HISTORY", 110, 120],
        ["EXAMEN", "EXAM", 140, 90],
        ["DIAGNOSTIC", "DIAGNOSIS", 170, 140],
        ["PLAN", "PLAN", 200, 100],
      ].map(([ro, en, y, w], i) => (
        <g key={i}>
          <text x={345} y={Number(y)} style={MONO} fill="var(--lp-muted)" data-pop>
            <BiT ro={String(ro)} en={String(en)} />
          </text>
          <line x1={345} y1={Number(y) + 10} x2={345 + Number(w)} y2={Number(y) + 10} stroke="var(--lp-hairline)" strokeWidth={6} data-draw />
        </g>
      ))}
      <rect x={445} y={215} width={65} height={16} fill="var(--lp-primary)" data-pop />
      <text x={477} y={226} style={MONO} fill="#fff" textAnchor="middle" data-pop>
        <BiT ro="CONFIRMI" en="CONFIRM" />
      </text>
    </svg>
  );
}

// Reception: the four booking channels (src/features/schedule/channels.ts)
// converge on one agenda; e-mail is the outbound leg back to the patient.
export function ChannelsDiagram() {
  const channels = [
    ["TELEFON · RECEPȚIA AI", "PHONE · AI RECEPTION"],
    ["RECEPȚIE", "FRONT DESK"],
    ["APLICAȚIA PACIENTULUI", "PATIENT APP"],
    ["VENIT DIRECT", "WALK-IN"],
  ];
  return (
    <svg aria-hidden viewBox="0 0 560 300" width="100%" className="block">
      {channels.map(([ro, en], i) => {
        const y = 60 + i * 55;
        return (
          <g key={i}>
            <rect x={40} y={y - 10} width={12} height={12} fill="var(--lp-primary)" data-pop />
            <text x={62} y={y} style={MONO} fill="var(--lp-muted)" data-pop>
              <BiT ro={ro} en={en} />
            </text>
            <path
              d={`M200 ${y - 4} C 290 ${y - 4}, 290 150, 360 150`}
              stroke="var(--lp-ink)"
              strokeWidth={1}
              fill="none"
              strokeDasharray="4 4"
              data-draw
            />
          </g>
        );
      })}
      <rect x={360} y={90} width={160} height={120} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} data-draw />
      <text x={440} y={115} style={MONO} fill="var(--lp-ink)" textAnchor="middle" data-pop>
        <BiT ro="AGENDA CABINETULUI" en="PRACTICE AGENDA" />
      </text>
      {[130, 150, 170, 190].map((y, i) => (
        <g key={i}>
          <rect x={375} y={y - 6} width={8} height={8} fill={i === 1 ? "var(--lp-primary)" : "var(--lp-hairline)"} data-pop />
          <line x1={392} y1={y - 2} x2={392 + 60 + i * 12} y2={y - 2} stroke="var(--lp-hairline)" strokeWidth={4} data-draw />
        </g>
      ))}
      <path d="M440 210 L440 262 L120 262" stroke="var(--lp-primary)" strokeWidth={1.5} fill="none" data-draw />
      <polygon points="120,257 110,262 120,267" fill="var(--lp-primary)" data-pop />
      <text x={130} y={284} style={MONO} fill="var(--lp-muted)" data-pop>
        <BiT ro="EMAIL CĂTRE PACIENT: CONFIRMARE, MEMENTO, MUTARE" en="E-MAIL TO THE PATIENT: CONFIRMATION, REMINDER, CHANGES" />
      </text>
    </svg>
  );
}

// Home: the four parts around the patient record.
export function PlatformDiagram() {
  const nodes = [
    ["SCRIB AI", "AI SCRIBE", 90, 70],
    ["RECEPȚIA AI", "AI RECEPTION", 470, 70],
    ["ASISTENT", "ASSISTANT", 90, 230],
    ["PACIENȚI", "PATIENTS", 470, 230],
  ];
  return (
    <svg aria-hidden viewBox="0 0 560 300" width="100%" className="block">
      {nodes.map(([ro, en, x, y], i) => (
        <g key={i}>
          <line x1={Number(x)} y1={Number(y)} x2={280} y2={150} stroke="var(--lp-ink)" strokeWidth={1} strokeDasharray="4 4" data-draw />
          <rect x={Number(x) - 60} y={Number(y) - 14} width={120} height={28} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} data-pop />
          <text x={Number(x)} y={Number(y) + 4} style={MONO} fill="var(--lp-ink)" textAnchor="middle" data-pop>
            <BiT ro={String(ro)} en={String(en)} />
          </text>
        </g>
      ))}
      <rect x={210} y={115} width={140} height={70} fill="var(--lp-primary)" data-pop />
      <text x={280} y={146} style={MONO} fill="#fff" textAnchor="middle" data-pop>
        <BiT ro="FIȘA PACIENTULUI" en="PATIENT RECORD" />
      </text>
      <text x={280} y={162} style={MONO} fill="#fff" textAnchor="middle" opacity={0.8} data-pop>
        <BiT ro="UN SINGUR LOC" en="ONE PLACE" />
      </text>
    </svg>
  );
}
