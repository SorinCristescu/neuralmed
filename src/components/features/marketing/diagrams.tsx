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
