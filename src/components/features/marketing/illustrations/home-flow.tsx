"use client";

import * as React from "react";
import Image from "next/image";
import { gsap } from "gsap";

import { Bi, BiT } from "@/components/features/landing/primitives";

import { MONO, SETTLE, TRAVEL, useIllustrationLoop } from "./use-illustration-loop";

// Home hero: the whole app as one flow, on its real screens. A rail lists the
// seven stages (booking → reminder → forms → visit → draft → documents →
// assistant); a signal walks down it while the stage shows the matching screen
// (a crop of public/docs/img, see scripts/marketing/hero-crops.mjs) with an
// animated overlay drawn in that screenshot's own pixels, so every tap and
// badge sits exactly on the real control. The markup shows the "Schița" stage
// finished, which is also the reduced-motion view.

type Scene = {
  id: string;
  w: number; // crop size in screenshot pixels (hero-crops.mjs)
  h: number;
  ro: string;
  en: string;
  tro: string;
  ten: string;
  alt: string;
};

const SCENES: Scene[] = [
  { id: "programare", w: 1095, h: 881, ro: "PROGRAMARE", en: "BOOKING", tro: "Din orice canal, în aceeași agendă", ten: "From any channel, into one agenda", alt: "Calendarul programărilor" },
  { id: "memento", w: 1139, h: 916, ro: "MEMENTO", en: "REMINDER", tro: "Pacientul confirmă din memento", ten: "The patient confirms from the reminder", alt: "Programările de azi" },
  { id: "formulare", w: 1110, h: 518, ro: "FORMULARE", en: "FORMS", tro: "Ce trimite pacientul ajunge ca propunere", ten: "What the patient sends arrives as a proposal", alt: "Propunerile de la pacient" },
  { id: "consultatia", w: 1258, h: 491, ro: "CONSULTAȚIA", en: "THE VISIT", tro: "Vorbiți cu pacientul", ten: "You talk to the patient", alt: "Înregistrarea consultației" },
  { id: "schita", w: 1151, h: 833, ro: "SCHIȚA", en: "THE DRAFT", tro: "Confirmați schița câmp cu câmp", ten: "You confirm the draft field by field", alt: "Revizuirea schiței Scrib AI" },
  { id: "documente", w: 1022, h: 760, ro: "DOCUMENTE", en: "DOCUMENTS", tro: "Scrisorile se completează din notă", ten: "Letters are filled in from the note", alt: "Scrisoarea medicală" },
  { id: "asistent", w: 1022, h: 690, ro: "ASISTENTUL", en: "ASSISTANT", tro: "Asistentul propune. Dumneavoastră confirmați.", ten: "The assistant proposes. You confirm.", alt: "Asistentul cu o programare de confirmat" },
];
const STATIC = 4; // the scene shown without motion
const D = 2.8; // seconds per scene
const RAIL = { x: 14, y0: 24, step: 50 };

// Overlay type in screenshot pixels: the app's own text is ~26 px there.
const O_MONO = { fontFamily: "var(--font-geist-mono)", fontSize: "26px", letterSpacing: ".04em" } as const;
const O_TYPE = { fontFamily: "var(--font-geist-mono)", fontSize: "30px" } as const;

function build(root: HTMLElement) {
  const all = (sel: string) => [...root.querySelectorAll<Element>(sel)];
  const o = (s: number, name: string) => all(`[data-s="${s}"][data-o="${name}"]`);
  const scene = (s: number) => all(`[data-scene="${s}"]`);
  const tap = (s: number, at: number) => {
    loop
      .fromTo(o(s, "tap"), { opacity: 0 }, { opacity: 1, duration: 0.2, ease: SETTLE, immediateRender: false }, at)
      .to(o(s, "tap"), { opacity: 0, duration: 0.35 }, at + 0.35);
  };
  const show = (s: number, name: string, at: number, from: gsap.TweenVars = { y: 6 }) =>
    loop.fromTo(o(s, name), { opacity: 0, ...from }, { opacity: 1, x: 0, y: 0, duration: 0.4, ease: SETTLE, immediateRender: false }, at);

  const reset = () => {
    gsap.set(all("[data-scene]"), { opacity: 0, y: 0 });
    gsap.set(all("[data-o]"), { opacity: 0 });
    gsap.set(all("[data-rail-on]"), { opacity: 0 });
    gsap.set(all("[data-o='block']"), { scaleY: 0, transformOrigin: "50% 0%" });
    gsap.set(all("[data-rail-pk]"), { y: 0 });
  };

  const entrance = gsap.timeline({ defaults: { ease: SETTLE } });
  entrance.from(all("[data-rail], [data-stage]"), { y: 10, opacity: 0, duration: 0.8, stagger: 0.12 });

  const loop = gsap.timeline({ repeat: -1, onRepeat: reset });
  reset();
  SCENES.forEach((_, s) => {
    const t = s * D;
    loop
      .fromTo(scene(s), { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.45, ease: SETTLE, immediateRender: false }, t)
      .to(all(`[data-rail-on="${s}"]`), { opacity: 1, duration: 0.3 }, t)
      .to(all("[data-rail-pk]"), { y: s * RAIL.step, duration: 0.5, ease: TRAVEL }, t)
      .to(scene(s), { opacity: 0, y: -6, duration: 0.35, ease: "power2.in" }, t + D - 0.35)
      .to(all(`[data-rail-on="${s}"]`), { opacity: 0, duration: 0.3 }, t + D - 0.2);
  });
  // 1 · Booking: the AI reception takes a call; the slot fills, tagged.
  show(0, "tag", 0.4);
  loop
    .to(o(0, "block"), { opacity: 1, scaleY: 1, duration: 0.5, ease: SETTLE }, 1.0)
    .to(o(0, "tag"), { opacity: 0, duration: 0.3 }, 2.1);
  // 2 · Reminder: the patient taps Confirm; the row turns Confirmed.
  show(1, "mail", D + 0.35, { y: 10 });
  tap(1, D + 1.0);
  loop.to(o(1, "mail"), { opacity: 0, y: 10, duration: 0.3 }, D + 1.5);
  show(1, "row", D + 1.55, {});
  show(1, "chip", D + 1.6, {});
  // 3 · Forms: sent from the patient app, accepted into the record.
  show(2, "sent", 2 * D + 0.35, { x: 10 });
  show(2, "frame", 2 * D + 0.9, {});
  show(2, "stamp", 2 * D + 1.6, { y: 4 });
  // 4 · The visit: recording runs; the draft comes after the visit.
  show(3, "timer", 3 * D + 0.3, {});
  show(3, "wave", 3 * D + 0.3, {});
  loop.to(o(3, "t2"), { opacity: 1, duration: 0.01 }, 3 * D + 0.9).to(o(3, "t3"), { opacity: 1, duration: 0.01 }, 3 * D + 1.4);
  loop.to(all("[data-s='3'][data-o='wave'] rect"), { scaleY: 0.35, transformOrigin: "50% 50%", duration: 0.22, ease: "sine.inOut", stagger: { each: 0.05, repeat: 5, yoyo: true } }, 3 * D + 0.3);
  tap(3, 3 * D + 1.7);
  show(3, "after", 3 * D + 2.0, { x: 8 });
  // 5 · The draft: confirm a field; the counter moves.
  tap(4, 4 * D + 0.6);
  show(4, "badge", 4 * D + 0.9, {});
  show(4, "count", 4 * D + 0.95, {});
  // 6 · Documents: the letter fills in from the note.
  show(5, "fo", 5 * D + 0.4, { x: -6 });
  show(5, "l1", 5 * D + 0.8, { x: -6 });
  show(5, "l2", 5 * D + 1.1, { x: -6 });
  show(5, "chip", 5 * D + 1.6, { y: 4 });
  // 7 · Assistant: you confirm its proposal.
  tap(6, 6 * D + 0.8);
  show(6, "stamp", 6 * D + 1.1, { x: -6 });
  loop.set({}, {}, SCENES.length * D);
  return { entrance, loop };
}

/** One overlay group, hidden in motion until its beat; shown in the static frame for the static scene. */
function O({ s, name, children }: { s: number; name: string; children: React.ReactNode }) {
  return (
    <g data-s={s} data-o={name} opacity={s === STATIC ? 1 : 0}>
      {children}
    </g>
  );
}

function Tap({ s, x, y, w, h }: { s: number; x: number; y: number; w: number; h: number }) {
  return (
    <g data-s={s} data-o="tap" opacity={0}>
      <rect x={x - 8} y={y - 8} width={w + 16} height={h + 16} fill="var(--lp-primary)" fillOpacity={0.12} stroke="var(--lp-primary)" strokeWidth={4} />
    </g>
  );
}

function Chip({ x, y, w, h, ro, en, fill = "var(--lp-primary)", color = "#fff" }: { x: number; y: number; w: number; h: number; ro: string; en: string; fill?: string; color?: string }) {
  return (
    <>
      <rect x={x} y={y} width={w} height={h} fill={fill} />
      <text x={x + w / 2} y={y + h / 2 + 9} style={O_MONO} fill={color} textAnchor="middle">
        <BiT ro={ro} en={en} />
      </text>
    </>
  );
}

function Overlay({ s }: { s: number }) {
  const sc = SCENES[s];
  return (
    <svg aria-hidden viewBox={`0 0 ${sc.w} ${sc.h}`} className="absolute inset-0 h-full w-full overflow-visible">
      {s === 0 && (
        <>
          <O s={0} name="block">
            <rect x={156} y={642} width={296} height={86} fill="var(--lp-primary)" />
            <text x={172} y={694} style={O_MONO} fill="#fff">Andrei Pop</text>
            <path d="M412 668 c0 12 10 24 22 24 l4 -6 -7 -5 -4 4 c-5 -2.5 -7.5 -6 -10 -10 l4 -4 -5 -7z" fill="none" stroke="#fff" strokeWidth={3} />
          </O>
          <O s={0} name="tag">
            <Chip x={156} y={572} w={560} h={56} ro="RECEPȚIA AI · APEL PRELUAT" en="AI RECEPTION · CALL TAKEN" fill="var(--lp-ink)" color="var(--lp-bg)" />
          </O>
        </>
      )}
      {s === 1 && (
        <>
          <O s={1} name="row">
            <rect x={4} y={742} width={1131} height={170} fill="none" stroke="var(--lp-primary)" strokeWidth={4} />
          </O>
          <O s={1} name="chip">
            <Chip x={901} y={823} w={200} h={38} ro="CONFIRMAT" en="CONFIRMED" />
          </O>
          <O s={1} name="mail">
            <rect x={60} y={420} width={700} height={300} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={4} />
            <text x={96} y={480} style={O_MONO} fill="var(--lp-muted)">
              <BiT ro="MEMENTO · MÂINE, 09:40" en="REMINDER · TOMORROW, 09:40" />
            </text>
            <text x={96} y={530} style={O_TYPE} fill="var(--lp-ink)">
              <BiT ro="Valentin Nemeș · dr. Ioana Marin" en="Valentin Nemeș · Dr. Ioana Marin" />
            </text>
            <Chip x={96} y={590} w={180} h={64} ro="CONFIRM" en="CONFIRM" />
            <rect x={296} y={590} width={130} height={64} fill="none" stroke="var(--lp-ink)" strokeWidth={3} />
            <text x={361} y={631} style={O_MONO} fill="var(--lp-ink)" textAnchor="middle">
              <BiT ro="MUT" en="MOVE" />
            </text>
            <rect x={446} y={590} width={180} height={64} fill="none" stroke="var(--lp-ink)" strokeWidth={3} />
            <text x={536} y={631} style={O_MONO} fill="var(--lp-ink)" textAnchor="middle">
              <BiT ro="ANULEZ" en="CANCEL" />
            </text>
          </O>
          <Tap s={1} x={96} y={590} w={180} h={64} />
        </>
      )}
      {s === 2 && (
        <>
          <O s={2} name="frame">
            <rect x={4} y={104} width={1102} height={410} fill="none" stroke="var(--lp-primary)" strokeWidth={4} strokeDasharray="14 10" />
          </O>
          <O s={2} name="sent">
            <Chip x={440} y={8} w={660} h={56} ro="TRIMIS DIN APLICAȚIA PACIENTULUI" en="SENT FROM THE PATIENT APP" fill="var(--lp-ink)" color="var(--lp-bg)" />
          </O>
          <O s={2} name="stamp">
            <Chip x={20} y={300} w={720} h={72} ro="ACCEPTAT ÎN FIȘĂ ✓" en="ACCEPTED INTO THE RECORD ✓" />
          </O>
        </>
      )}
      {s === 3 && (
        <>
          <O s={3} name="timer">
            <rect x={114} y={214} width={196} height={70} fill="var(--lp-surface)" />
          </O>
          <O s={3} name="timer">
            <text x={123} y={272} style={{ fontFamily: "var(--font-geist-mono)", fontSize: "60px" }} fill="var(--lp-ink)">00:07</text>
          </O>
          <O s={3} name="t2">
            <rect x={114} y={214} width={196} height={70} fill="var(--lp-surface)" />
            <text x={123} y={272} style={{ fontFamily: "var(--font-geist-mono)", fontSize: "60px" }} fill="var(--lp-ink)">06:31</text>
          </O>
          <O s={3} name="t3">
            <rect x={114} y={214} width={196} height={70} fill="var(--lp-surface)" />
            <text x={123} y={272} style={{ fontFamily: "var(--font-geist-mono)", fontSize: "60px" }} fill="var(--lp-ink)">12:48</text>
          </O>
          <O s={3} name="wave">
            <g fill="var(--lp-primary)">
              {[30, 52, 22, 60, 38, 56, 26, 46, 34, 58, 24, 42].map((h, i) => (
                <rect key={i} x={640 + i * 18} y={246 - h / 2} width={8} height={h} />
              ))}
            </g>
          </O>
          <Tap s={3} x={266} y={335} w={420} h={92} />
          <O s={3} name="after">
            <Chip x={710} y={350} w={540} h={62} ro="SCHIȚA VINE DUPĂ VIZITĂ" en="THE DRAFT COMES AFTER" fill="var(--lp-ink)" color="var(--lp-bg)" />
          </O>
        </>
      )}
      {s === 4 && (
        <>
          <O s={4} name="count">
            <rect x={0} y={10} width={66} height={40} fill="var(--lp-surface)" />
            <text x={2} y={40} style={{ ...O_MONO, fontWeight: 600 }} fill="var(--lp-primary)">1/14</text>
          </O>
          <O s={4} name="badge">
            <Chip x={925} y={316} w={196} h={44} ro="CONFIRMAT ✓" en="CONFIRMED ✓" />
          </O>
          <Tap s={4} x={39} y={480} w={312} h={65} />
        </>
      )}
      {s === 5 && (
        <>
          <O s={5} name="fo">
            <text x={70} y={360} style={O_TYPE} fill="var(--lp-ink)">F.O. 1287</text>
          </O>
          <O s={5} name="l1">
            <text x={70} y={536} style={O_TYPE} fill="var(--lp-ink)">
              <BiT ro="Control trimestrial și reînnoirea" en="Quarterly check-up and renewal" />
            </text>
          </O>
          <O s={5} name="l2">
            <text x={70} y={580} style={O_TYPE} fill="var(--lp-ink)">
              <BiT ro="rețetei. Fără acuze." en="of the prescription. No complaints." />
            </text>
          </O>
          <O s={5} name="chip">
            <Chip x={540} y={20} w={470} h={56} ro="SCHIȚATĂ DIN NOTĂ" en="DRAFTED FROM THE NOTE" />
          </O>
        </>
      )}
      {s === 6 && (
        <>
          <Tap s={6} x={52} y={595} w={189} h={67} />
          <O s={6} name="stamp">
            <Chip x={470} y={595} w={320} h={67} ro="PROGRAMAT ✓" en="BOOKED ✓" />
          </O>
        </>
      )}
    </svg>
  );
}

export function HomeFlow() {
  const ref = React.useRef<HTMLDivElement>(null);
  useIllustrationLoop(ref, build);

  return (
    <div ref={ref} data-nm-loop className="grid gap-5 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
      {/* The rail: the seven stages, the current one lit. */}
      <svg data-rail aria-hidden viewBox={`0 0 152 ${RAIL.y0 * 2 + RAIL.step * 6}`} className="max-sm:hidden h-auto w-full self-center overflow-visible">
        <line x1={RAIL.x} y1={RAIL.y0} x2={RAIL.x} y2={RAIL.y0 + RAIL.step * 6} stroke="var(--lp-hairline)" strokeWidth={1} strokeDasharray="3 4" />
        {SCENES.map((sc, s) => {
          const y = RAIL.y0 + s * RAIL.step;
          return (
            <g key={sc.id}>
              <circle cx={RAIL.x} cy={y} r={5} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1} />
              <text x={RAIL.x + 16} y={y + 3.5} style={MONO} fill="var(--lp-muted)">
                <BiT ro={sc.ro} en={sc.en} />
              </text>
              <g data-rail-on={s} opacity={s === STATIC ? 1 : 0}>
                <circle cx={RAIL.x} cy={y} r={5} fill="var(--lp-primary)" />
                <text x={RAIL.x + 16} y={y + 3.5} style={MONO} fill="var(--lp-ink)">
                  <BiT ro={sc.ro} en={sc.en} />
                </text>
              </g>
            </g>
          );
        })}
        <rect data-rail-pk x={RAIL.x - 3.5} y={RAIL.y0 - 3.5} width={7} height={7} fill="var(--lp-primary)" transform={`translate(0 ${STATIC * RAIL.step})`} />
      </svg>

      {/* The stage: one real screen per stage, with what happens on it. */}
      <div data-stage className="relative aspect-[404/400] border border-(--lp-line) bg-(--lp-surface) shadow-[6px_6px_0_var(--lp-primary)]">
        {SCENES.map((sc, s) => (
          <div key={sc.id} data-scene={s} className="absolute inset-0 flex flex-col p-4" style={{ opacity: s === STATIC ? 1 : 0 }}>
            <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-(--lp-muted)">
              {String(s + 1).padStart(2, "0")} · <Bi ro={sc.ro} en={sc.en} />
            </div>
            <div className="mt-1.5 mb-3 font-sans text-[17px] leading-tight font-semibold text-(--lp-ink)">
              <Bi ro={sc.tro} en={sc.ten} />
            </div>
            <div className="relative w-full overflow-hidden border border-(--lp-hairline)" style={{ aspectRatio: `${sc.w} / ${sc.h}` }}>
              <Image
                src={`/assets/hero/${sc.id}.light.webp`}
                alt={sc.alt}
                fill
                sizes="(min-width: 1024px) 420px, 90vw"
                priority={s === 0 || s === STATIC}
                className="object-cover dark:hidden"
              />
              <Image
                src={`/assets/hero/${sc.id}.dark.webp`}
                alt=""
                aria-hidden
                fill
                sizes="(min-width: 1024px) 420px, 90vw"
                className="hidden object-cover dark:block"
              />
              <Overlay s={s} />
            </div>
          </div>
        ))}
        <span className="pointer-events-none absolute -bottom-7 right-0 font-mono text-[10px] tracking-[0.06em] text-(--lp-muted) uppercase">
          <Bi ro="Ecrane reale · cabinet demo" en="Real screens · demo practice" />
        </span>
      </div>
    </div>
  );
}
