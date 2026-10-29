import * as React from "react";

import { BiT } from "./primitives";

// The capability diagrams, ported from the design artifact
// (NeuralMed Landing.dc.html). Animation hooks: [data-draw] strokes draw on
// (DrawSVG), [data-pop] elements pop in (y+opacity), [data-grow] bars grow
// from the baseline — choreography in motion.ts follows gsap-spec.md § 3.
// Mono labels stay uppercase-in-source (SVG text has no text-transform).

const MONO_9 = {
  fontFamily: "var(--font-geist-mono)",
  fontSize: "9px",
  letterSpacing: ".05em",
} as const;
const MONO_95 = {
  fontFamily: "var(--font-geist-mono)",
  fontSize: "9.5px",
  letterSpacing: ".05em",
} as const;
const MONO_10 = {
  fontFamily: "var(--font-geist-mono)",
  fontSize: "10px",
  letterSpacing: ".04em",
} as const;

// 05 — the scribe: listening bars flow into the form; the diagnosis field
// is an empty dashed indigo box (only the physician fills it); the drawn
// physician's confirmation is the finale.
export function ScribeDiagram() {
  return (
    <svg id="dgm-scribe" aria-hidden viewBox="0 0 560 320" width="100%" className="block">
      <g id="dgm-scribe-listen">
        <g style={MONO_95}>
          <text x={70} y={66} textAnchor="middle" fill="var(--lp-muted)" data-pop>
            <BiT ro="AUDIO" en="AUDIO" />
          </text>
        </g>
        <g fill="var(--lp-primary)">
          <rect x={52} y={88} width={5} height={18} data-pop />
          <rect x={61} y={80} width={5} height={34} data-pop />
          <rect x={70} y={74} width={5} height={46} data-pop />
          <rect x={79} y={80} width={5} height={34} data-pop />
          <rect x={88} y={88} width={5} height={18} data-pop />
        </g>
        <line id="dgm-scribe-flow" x1={104} y1={97} x2={160} y2={97} stroke="var(--lp-ink)" strokeWidth={1.5} data-draw />
      </g>
      <rect id="dgm-scribe-doc" x={170} y={24} width={240} height={272} fill="none" stroke="var(--lp-ink)" strokeWidth={1.5} data-draw />
      <g id="dgm-scribe-fields" style={MONO_9}>
        <text x={192} y={62} fill="var(--lp-faint)" data-pop>
          <BiT ro="MOTIVUL VIZITEI" en="REASON FOR VISIT" />
        </text>
        <line x1={192} y1={76} x2={388} y2={76} stroke="var(--lp-hairline)" strokeWidth={6} data-pop />
        <rect id="dgm-scribe-check-1" x={376} y={52} width={12} height={12} fill="var(--lp-primary)" data-pop />
        <text x={192} y={112} fill="var(--lp-faint)" data-pop>
          <BiT ro="EXAMEN CLINIC" en="CLINICAL EXAM" />
        </text>
        <line x1={192} y1={126} x2={388} y2={126} stroke="var(--lp-hairline)" strokeWidth={6} data-pop />
        <line x1={192} y1={140} x2={340} y2={140} stroke="var(--lp-hairline)" strokeWidth={6} data-pop />
        <rect id="dgm-scribe-check-2" x={376} y={102} width={12} height={12} fill="var(--lp-primary)" data-pop />
        <text x={192} y={176} fill="var(--lp-faint)" data-pop>
          <BiT ro="DIAGNOSTIC — DOAR TU" en="DIAGNOSIS — ONLY YOU" />
        </text>
        <rect x={192} y={188} width={196} height={22} fill="none" stroke="var(--lp-primary)" strokeWidth={1} strokeDasharray="3 3" data-pop />
        <text x={192} y={240} fill="var(--lp-faint)" data-pop>
          <BiT ro="CONFIRMAREA MEDICULUI" en="PHYSICIAN CONFIRMATION" />
        </text>
      </g>
      <path
        id="dgm-scribe-sig"
        d="M192,268 C210,250 224,278 240,262 C256,246 268,272 288,258 C302,248 314,262 330,256"
        fill="none"
        stroke="var(--lp-primary)"
        strokeWidth={2}
        data-draw
      />
      <text x={440} y={286} textAnchor="middle" style={MONO_95} fill="var(--lp-ink)" data-pop>
        <BiT ro="TU CONFIRMI" en="YOU CONFIRM" />
      </text>
    </svg>
  );
}

// 07 — ask me anything: your question links to the on-screen answer card;
// clinical answers render on screen unless the physician turns on read-aloud.
export function AskDiagram() {
  return (
    <svg id="dgm-ask" aria-hidden viewBox="0 0 560 300" width="100%" className="block">
      <g id="dgm-ask-q">
        <rect x={260} y={30} width={264} height={44} fill="none" stroke="var(--lp-ink)" strokeWidth={1.5} data-pop />
        <text
          x={392}
          y={57}
          textAnchor="middle"
          style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", letterSpacing: ".02em" }}
          fill="var(--lp-ink)"
          data-pop
        >
          <BiT ro="Cine e pacientul de la 15:00?" en="Who’s my 3 p.m.?" />
        </text>
        <text x={524} y={90} textAnchor="end" style={MONO_9} fill="var(--lp-faint)" data-pop>
          <BiT ro="TU — TEXT SAU VOCE" en="YOU — TEXT OR VOICE" />
        </text>
      </g>
      <line id="dgm-ask-link" x1={392} y1={74} x2={200} y2={128} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <g id="dgm-ask-card">
        <rect x={36} y={128} width={300} height={118} fill="var(--lp-panel)" data-pop />
        <text x={56} y={156} style={MONO_9} fill="var(--lp-faint)" data-pop>
          <BiT ro="RĂSPUNSUL MEU — PE ECRAN, INSTANT" en="MY ANSWER — ON SCREEN, INSTANT" />
        </text>
        <text
          x={56}
          y={182}
          style={{ fontFamily: "var(--font-inter)", fontSize: "16px", fontWeight: 600 }}
          fill="var(--lp-ink)"
          data-pop
        >
          15:00 — Elena Marinescu
        </text>
        <text x={56} y={206} style={MONO_10} fill="var(--lp-muted)" data-pop>
          <BiT ro="CONTROL HTA · PROGRAMARE CONFIRMATĂ" en="HTN FOLLOW-UP · APPOINTMENT CONFIRMED" />
        </text>
        <rect x={56} y={220} width={12} height={12} fill="var(--lp-primary)" data-pop />
        <text x={76} y={230} style={MONO_9} fill="var(--lp-primary)" data-pop>
          <BiT ro="CONFIRMAT" en="CONFIRMED" />
        </text>
      </g>
      <g id="dgm-ask-voice" fill="var(--lp-primary)">
        <rect x={392} y={180} width={5} height={16} data-pop />
        <rect x={401} y={172} width={5} height={32} data-pop />
        <rect x={410} y={166} width={5} height={44} data-pop />
        <rect x={419} y={172} width={5} height={32} data-pop />
        <rect x={428} y={180} width={5} height={16} data-pop />
      </g>
      <text x={414} y={232} textAnchor="middle" style={MONO_9} fill="var(--lp-faint)" data-pop>
        <BiT ro="RĂSPUNS CLINIC: PE ECRAN, IMPLICIT" en="CLINICAL ANSWERS: ON SCREEN BY DEFAULT" />
      </text>
      <text x={280} y={282} textAnchor="middle" style={MONO_95} fill="var(--lp-faint)" data-pop>
        <BiT
          ro="DOAR PACIENȚII TĂI · POATE FI CINEVA ÎN CAMERĂ"
          en="YOUR PATIENTS ONLY · SOMEONE MAY BE IN THE ROOM"
        />
      </text>
    </svg>
  );
}

// 08 — I act: a spoken command runs through my steps into the proposal
// card that waits for your click. Nothing auto-executes.
export function ActDiagram() {
  return (
    <svg id="dgm-act" aria-hidden viewBox="0 0 560 340" width="100%" className="block">
      <rect id="dgm-act-cmd" x={36} y={28} width={280} height={44} fill="none" stroke="var(--lp-ink)" strokeWidth={1.5} data-pop />
      <text
        x={176}
        y={55}
        textAnchor="middle"
        style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px" }}
        fill="var(--lp-ink)"
        data-pop
      >
        <BiT ro="Mută-l pe Ionescu de la 14:30." en="Move Ionescu from 2:30." />
      </text>
      <line id="dgm-act-arrow-1" x1={90} y1={72} x2={90} y2={112} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <g id="dgm-act-step-1" style={MONO_10}>
        <rect x={36} y={112} width={220} height={38} fill="var(--lp-panel)" data-pop />
        <text x={146} y={135} textAnchor="middle" fill="var(--lp-soft)" data-pop>
          <BiT ro="CAUT PRIMA ORĂ LIBERĂ" en="I FIND THE NEXT FREE SLOT" />
        </text>
      </g>
      <line id="dgm-act-arrow-2" x1={90} y1={150} x2={90} y2={190} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <g id="dgm-act-step-2" style={MONO_10}>
        <rect x={36} y={190} width={220} height={38} fill="var(--lp-panel)" data-pop />
        <text x={146} y={213} textAnchor="middle" fill="var(--lp-soft)" data-pop>
          <BiT ro="PROPUNERE: JOI, 11:00" en="PROPOSAL: THU, 11:00" />
        </text>
      </g>
      <line id="dgm-act-link" x1={256} y1={209} x2={330} y2={209} stroke="var(--lp-ink)" strokeWidth={1.5} data-draw />
      <g id="dgm-act-confirm-card">
        <rect x={330} y={120} width={196} height={178} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={2} data-pop />
        <rect x={330} y={120} width={196} height={30} fill="var(--lp-ink)" data-pop />
        <text
          x={428}
          y={139}
          textAnchor="middle"
          style={{ fontFamily: "var(--font-geist-mono)", fontSize: "8.5px", letterSpacing: ".06em" }}
          fill="var(--lp-surface)"
          data-pop
        >
          <BiT ro="PROPUNERE — DECIZIA E A TA" en="PROPOSAL — YOUR CALL" />
        </text>
        <text x={348} y={176} style={{ fontFamily: "var(--font-geist-mono)", fontSize: "9.5px" }} fill="var(--lp-soft)" data-pop>
          <BiT ro="M. Ionescu → Joi 11:00" en="M. Ionescu → Thu 11:00" />
        </text>
        <text x={348} y={196} style={{ fontFamily: "var(--font-geist-mono)", fontSize: "9px" }} fill="var(--lp-faint)" data-pop>
          <BiT ro="CALENDAR ACTUALIZAT LA CLICK" en="CALENDAR UPDATES ON CLICK" />
        </text>
        <rect id="dgm-act-btn-confirm" x={348} y={216} width={160} height={30} fill="var(--lp-primary)" data-pop />
        <text x={428} y={235} textAnchor="middle" style={MONO_95} fill="var(--lp-surface)" data-pop>
          <BiT ro="CONFIRMĂ" en="CONFIRM" />
        </text>
        <rect id="dgm-act-btn-reject" x={348} y={252} width={160} height={30} fill="none" stroke="var(--lp-ink)" strokeWidth={1} data-pop />
        <text x={428} y={271} textAnchor="middle" style={MONO_95} fill="var(--lp-ink)" data-pop>
          <BiT ro="RENUNȚĂ" en="CANCEL" />
        </text>
      </g>
      <text x={280} y={326} textAnchor="middle" style={MONO_95} fill="var(--lp-faint)" data-pop>
        <BiT
          ro="NIMIC NU SE EXECUTĂ SINGUR — FIECARE ACȚIUNE AȘTEAPTĂ CLICK-UL TĂU"
          en="NOTHING AUTO-EXECUTES — EVERY ACTION WAITS FOR YOUR CLICK"
        />
      </text>
    </svg>
  );
}

