import * as React from "react";

import { BiT } from "./primitives";

// The seven capability diagrams, ported 1:1 from the design artifact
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

// 03 — the patient journey: six stations on one line, the medical act in
// ink (not indigo — it is the physician's), recall looping back to booking.
export function JourneyDiagram() {
  return (
    <svg id="dgm-journey" aria-hidden viewBox="0 0 560 300" width="100%" className="block">
      <line
        id="dgm-journey-line"
        x1={40}
        y1={130}
        x2={520}
        y2={130}
        stroke="var(--lp-ink)"
        strokeWidth={1.5}
        data-draw
      />
      <g id="dgm-journey-nodes">
        <rect id="dgm-journey-node-1" x={49} y={124} width={12} height={12} fill="var(--lp-primary)" data-pop />
        <rect id="dgm-journey-node-2" x={141} y={124} width={12} height={12} fill="var(--lp-primary)" data-pop />
        <rect id="dgm-journey-node-3" x={233} y={124} width={12} height={12} fill="var(--lp-primary)" data-pop />
        <rect id="dgm-journey-node-4" x={325} y={124} width={12} height={12} fill="var(--lp-ink)" data-pop />
        <rect id="dgm-journey-node-5" x={417} y={124} width={12} height={12} fill="var(--lp-primary)" data-pop />
        <rect id="dgm-journey-node-6" x={500} y={124} width={12} height={12} fill="var(--lp-primary)" data-pop />
      </g>
      <g
        style={{ fontFamily: "var(--font-geist-mono)", fontSize: "9.5px", letterSpacing: ".04em" }}
        fill="var(--lp-muted)"
        textAnchor="middle"
      >
        <g data-l="ro">
          <text x={55} y={160} data-pop>PROGRAMARE</text>
          <text x={147} y={160} data-pop>REMINDER</text>
          <text x={239} y={160} data-pop>INTAKE</text>
          <text x={331} y={160} data-pop fill="var(--lp-ink)">CONSULT</text>
          <text x={423} y={160} data-pop>SUMAR</text>
          <text x={506} y={160} data-pop>RECALL</text>
        </g>
        <g data-l="en">
          <text x={55} y={160} data-pop>BOOKING</text>
          <text x={147} y={160} data-pop>REMINDER</text>
          <text x={239} y={160} data-pop>INTAKE</text>
          <text x={331} y={160} data-pop fill="var(--lp-ink)">VISIT</text>
          <text x={423} y={160} data-pop>SUMMARY</text>
          <text x={506} y={160} data-pop>RECALL</text>
        </g>
      </g>
      <text x={331} y={108} textAnchor="middle" style={MONO_9} fill="var(--lp-faint)" data-pop>
        <BiT ro="ACTUL MEDICAL — AL TĂU" en="THE MEDICAL ACT — YOURS" />
      </text>
      <path
        id="dgm-journey-loop"
        d="M506,180 C506,236 55,236 55,180"
        fill="none"
        stroke="var(--lp-hairline)"
        strokeWidth={1}
        strokeDasharray="4 4"
        data-pop
      />
      <path
        id="dgm-journey-loop-head"
        d="M50,188 L55,178 L60,188"
        fill="none"
        stroke="var(--lp-hairline)"
        strokeWidth={1}
        data-pop
      />
      <text x={280} y={252} textAnchor="middle" style={MONO_95} fill="var(--lp-faint)" data-pop>
        <BiT
          ro="CICLUL SE ÎNCHIDE — RECALL DEVINE PROGRAMARE"
          en="THE LOOP CLOSES — RECALL BECOMES A BOOKING"
        />
      </text>
    </svg>
  );
}

// 04 — always on: the 24/7 clock ring, three channels feeding it.
export function AlwaysDiagram() {
  return (
    <svg id="dgm-always" aria-hidden viewBox="0 0 560 300" width="100%" className="block">
      <circle
        id="dgm-always-ring"
        cx={170}
        cy={150}
        r={92}
        fill="none"
        stroke="var(--lp-ink)"
        strokeWidth={1.5}
        data-draw
      />
      <g id="dgm-always-ticks" stroke="var(--lp-hairline)" strokeWidth={1}>
        <line x1={170} y1={52} x2={170} y2={64} data-pop />
        <line x1={268} y1={150} x2={256} y2={150} data-pop />
        <line x1={170} y1={248} x2={170} y2={236} data-pop />
        <line x1={72} y1={150} x2={84} y2={150} data-pop />
      </g>
      <text
        x={170}
        y={162}
        textAnchor="middle"
        style={{ fontFamily: "var(--font-inter)", fontSize: "38px", fontWeight: 700, letterSpacing: "-0.02em" }}
        fill="var(--lp-ink)"
        data-pop
      >
        24/7
      </text>
      <text x={170} y={188} textAnchor="middle" style={{ ...MONO_9, letterSpacing: ".06em" }} fill="var(--lp-faint)" data-pop>
        00:00 — 24:00
      </text>
      <g style={MONO_10}>
        <rect x={380} y={62} width={140} height={34} fill="none" stroke="var(--lp-ink)" strokeWidth={1} data-pop />
        <text x={450} y={83} textAnchor="middle" fill="var(--lp-ink)" data-pop>
          WHATSAPP
        </text>
        <rect x={380} y={133} width={140} height={34} fill="none" stroke="var(--lp-ink)" strokeWidth={1} data-pop />
        <text x={450} y={154} textAnchor="middle" fill="var(--lp-ink)" data-pop>
          <BiT ro="TELEFON" en="PHONE" />
        </text>
        <rect x={380} y={204} width={140} height={34} fill="none" stroke="var(--lp-ink)" strokeWidth={1} data-pop />
        <text x={450} y={225} textAnchor="middle" fill="var(--lp-ink)" data-pop>
          <BiT ro="PORTAL PACIENT" en="PATIENT PORTAL" />
        </text>
      </g>
      <line id="dgm-always-ch-1" x1={380} y1={79} x2={252} y2={112} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <line id="dgm-always-ch-2" x1={380} y1={150} x2={262} y2={150} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <line id="dgm-always-ch-3" x1={380} y1={221} x2={252} y2={188} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <text x={280} y={284} textAnchor="middle" style={MONO_95} fill="var(--lp-faint)" data-pop>
        <BiT
          ro="NICIUN APEL RATAT NU MAI E O PROGRAMARE PIERDUTĂ"
          en="NO MISSED CALL BECOMES A LOST APPOINTMENT"
        />
      </text>
    </svg>
  );
}

// 05 — the scribe: listening bars flow into the form; the diagnosis field
// is an empty dashed indigo box (only the physician fills it); the drawn
// signature is the finale.
export function ScribeDiagram() {
  return (
    <svg id="dgm-scribe" aria-hidden viewBox="0 0 560 320" width="100%" className="block">
      <g id="dgm-scribe-listen">
        <g style={MONO_95}>
          <text x={70} y={66} textAnchor="middle" fill="var(--lp-muted)" data-pop>
            <BiT ro="ASCULT" en="I LISTEN" />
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
          <BiT ro="SEMNĂTURA MEDICULUI" en="PHYSICIAN SIGNATURE" />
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
        <BiT ro="TU SEMNEZI" en="YOU SIGN" />
      </text>
    </svg>
  );
}

// 06 — paperwork: the stack of forms flows into the dark CNAS·SIUI block,
// with your confirmation check.
export function PaperDiagram() {
  return (
    <svg id="dgm-paper" aria-hidden viewBox="0 0 560 280" width="100%" className="block">
      <rect id="dgm-paper-form-3" x={64} y={72} width={150} height={150} fill="var(--lp-surface)" stroke="var(--lp-hairline)" strokeWidth={1} data-pop />
      <rect id="dgm-paper-form-2" x={52} y={60} width={150} height={150} fill="var(--lp-surface)" stroke="var(--lp-faint)" strokeWidth={1} data-pop />
      <rect id="dgm-paper-form-1" x={40} y={48} width={150} height={150} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} data-pop />
      <g stroke="var(--lp-hairline)" strokeWidth={5}>
        <line x1={58} y1={80} x2={172} y2={80} data-pop />
        <line x1={58} y1={100} x2={172} y2={100} data-pop />
        <line x1={58} y1={120} x2={140} y2={120} data-pop />
      </g>
      <text x={115} y={176} textAnchor="middle" style={MONO_95} fill="var(--lp-muted)" data-pop>
        <BiT ro="FACTURI · TRIMITERI" en="INVOICES · REFERRALS" />
      </text>
      <line id="dgm-paper-arrow" x1={214} y1={136} x2={330} y2={136} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <path id="dgm-paper-arrow-head" d="M322,130 L332,136 L322,142" fill="none" stroke="var(--lp-primary)" strokeWidth={1.5} data-pop />
      <rect id="dgm-paper-box" x={344} y={88} width={176} height={96} fill="var(--lp-ink)" data-pop />
      <text
        x={432}
        y={130}
        textAnchor="middle"
        style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", letterSpacing: ".06em" }}
        fill="var(--lp-surface)"
        data-pop
      >
        CNAS · SIUI
      </text>
      <text x={432} y={152} textAnchor="middle" style={MONO_9} fill="var(--lp-faint)" data-pop>
        <BiT ro="EXPORT — CONFIRMAT DE TINE" en="EXPORT — CONFIRMED BY YOU" />
      </text>
      <rect id="dgm-paper-check" x={510} y={78} width={14} height={14} fill="var(--lp-primary)" data-pop />
      <text x={280} y={252} textAnchor="middle" style={MONO_95} fill="var(--lp-faint)" data-pop>
        <BiT
          ro="TOT CE E ÎN JURUL ACTULUI MEDICAL — NICIODATĂ ACTUL ÎN SINE"
          en="EVERYTHING AROUND THE MEDICAL ACT — NEVER THE ACT ITSELF"
        />
      </text>
    </svg>
  );
}

// 07 — ask me anything: your question links to the on-screen answer card;
// clinical answers render on screen, never aloud.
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
          <BiT ro="CONTROL HTA · A CONFIRMAT IERI" en="HTN FOLLOW-UP · CONFIRMED YESTERDAY" />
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
        <BiT ro="RĂSPUNS CLINIC: PE ECRAN, NU CU VOCE TARE" en="CLINICAL ANSWERS: ON SCREEN, NOT ALOUD" />
      </text>
      <text x={280} y={282} textAnchor="middle" style={MONO_95} fill="var(--lp-faint)" data-pop>
        <BiT
          ro="DOAR PACIENȚII TĂI · POATE FI CINEVA ÎN CABINET"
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
        <BiT ro="Anulează ora de la 14:30." en="Cancel my 2:30." />
      </text>
      <line id="dgm-act-arrow-1" x1={90} y1={72} x2={90} y2={112} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <g id="dgm-act-step-1" style={MONO_10}>
        <rect x={36} y={112} width={220} height={38} fill="var(--lp-panel)" data-pop />
        <text x={146} y={135} textAnchor="middle" fill="var(--lp-soft)" data-pop>
          <BiT ro="SUN PACIENTUL" en="I CALL THE PATIENT" />
        </text>
      </g>
      <line id="dgm-act-arrow-2" x1={90} y1={150} x2={90} y2={190} stroke="var(--lp-primary)" strokeWidth={1.5} data-draw />
      <g id="dgm-act-step-2" style={MONO_10}>
        <rect x={36} y={190} width={220} height={38} fill="var(--lp-panel)" data-pop />
        <text x={146} y={213} textAnchor="middle" fill="var(--lp-soft)" data-pop>
          <BiT ro="REPROGRAMAT: JOI, 11:00" en="RESCHEDULED: THU, 11:00" />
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
          <BiT ro="PROPUNERE — DECIZI TU" en="PROPOSAL — YOUR CALL" />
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
          <BiT ro="RESPINGE" en="REJECT" />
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

// 09 — the cost: three staff-salary bars vs my one indigo bar.
export function CostDiagram() {
  return (
    <svg id="dgm-cost" aria-hidden viewBox="0 0 560 300" width="100%" className="block">
      <line id="dgm-cost-axis" x1={40} y1={240} x2={520} y2={240} stroke="var(--lp-ink)" strokeWidth={1.5} data-draw />
      <rect id="dgm-cost-bar-1" x={70} y={70} width={64} height={170} fill="none" stroke="var(--lp-ink)" strokeWidth={1.5} data-grow />
      <rect id="dgm-cost-bar-2" x={158} y={100} width={64} height={140} fill="none" stroke="var(--lp-ink)" strokeWidth={1.5} data-grow />
      <rect id="dgm-cost-bar-3" x={246} y={124} width={64} height={116} fill="none" stroke="var(--lp-ink)" strokeWidth={1.5} data-grow />
      <rect id="dgm-cost-bar-me" x={392} y={196} width={64} height={44} fill="var(--lp-primary)" data-grow />
      <g style={MONO_9} fill="var(--lp-muted)" textAnchor="middle">
        <text x={102} y={262} data-pop>
          <BiT ro="RECEPȚIE" en="RECEPTION" />
        </text>
        <text x={190} y={262} data-pop>
          <BiT ro="SCRIB" en="SCRIBE" />
        </text>
        <text x={278} y={262} data-pop>
          <BiT ro="COORDONATOR" en="COORDINATOR" />
        </text>
        <text x={424} y={262} fill="var(--lp-primary)" data-pop>
          <BiT ro="EU" en="ME" />
        </text>
      </g>
      <path id="dgm-cost-bracket" d="M70,52 L70,42 L310,42 L310,52" fill="none" stroke="var(--lp-hairline)" strokeWidth={1} data-pop />
      <text x={190} y={32} textAnchor="middle" style={MONO_95} fill="var(--lp-faint)" data-pop>
        <BiT ro="3 SALARII, CONCEDII, FLUCTUAȚIE" en="3 SALARIES, LEAVE, TURNOVER" />
      </text>
      <text x={424} y={184} textAnchor="middle" style={MONO_95} fill="var(--lp-primary)" data-pop>
        <BiT ro="O FRACȚIUNE" en="A FRACTION" />
      </text>
    </svg>
  );
}
