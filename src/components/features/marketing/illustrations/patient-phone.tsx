"use client";

import * as React from "react";
import { gsap } from "gsap";

import { BiT } from "@/components/features/landing/primitives";

import { SETTLE, useIllustrationLoop } from "./use-illustration-loop";

// Pacienți hero: a phone close to an iPhone (Dynamic Island, 9:41, side
// buttons, home indicator; no Apple marks) running a short story of the
// patient account, on the portal's real tabs (PortalShell: Acasă, Programări,
// Mesaje, Profil): sign in with the 6-digit code sent by e-mail; confirm the
// next appointment; fill in the pre-visit questionnaire, which reaches the
// practice as a proposal; open "Aveți un document nou" (record-news-email.ts)
// and find the summary, prescription, labs and the Physician's note.
// The markup shows the home screen, which is also the reduced-motion view.

const W = 220;
const H = 452;
const SCREEN = { x: 12, y: 12, w: 186, h: 416, r: 29 };
const X0 = 24; // content left edge
const CW = 162; // content width

const INTER = { fontFamily: "var(--font-inter)", fontWeight: 600, fontSize: "13px" } as const;
const BODY = { fontFamily: "var(--font-geist-mono)", fontSize: "8.5px" } as const;
const LABEL = { fontFamily: "var(--font-geist-mono)", fontSize: "7.5px", letterSpacing: ".05em" } as const;
const CODE = [4, 8, 2, 7, 1, 5];
const QUESTIONS = [
  { ro: "Durere în piept la efort?", en: "Chest pain on exertion?" },
  { ro: "Fumați?", en: "Do you smoke?" },
  { ro: "Alergii la medicamente?", en: "Drug allergies?" },
];
const DOCS = [
  { ro: "Sumarul vizitei", en: "Visit summary", sro: "PE ÎNȚELES", sen: "IN PLAIN WORDS" },
  { ro: "Rețetă", en: "Prescription", sro: "PDF", sen: "PDF" },
  { ro: "Analize", en: "Labs", sro: "CONFIRMATE DE MEDIC", sen: "CONFIRMED BY YOUR DOCTOR" },
  { ro: "Nota de la medic", en: "Physician's note", sro: "", sen: "" },
];

function build(svg: SVGSVGElement) {
  const all = (sel: string) => [...svg.querySelectorAll<SVGElement>(sel)];
  const one = (sel: string) => svg.querySelector<SVGElement>(sel)!;
  const screen = (n: number) => one(`[data-screen="${n}"]`);
  const tap = (x: number, y: number, at: number) => {
    const t = one("[data-tap]");
    loop
      .set(one("[data-tap-at]"), { x, y }, at)
      .fromTo(t, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: SETTLE, immediateRender: false }, at)
      .to(t, { opacity: 0, duration: 0.35 }, at + 0.3);
  };
  const slide = (from: number, to: number, at: number) => {
    loop
      .fromTo(screen(to), { x: 60, opacity: 0 }, { x: 0, opacity: 1, duration: 0.6, ease: SETTLE, immediateRender: false }, at)
      .to(screen(from), { x: -40, opacity: 0, duration: 0.5, ease: SETTLE }, at);
  };

  const reset = () => {
    gsap.set(all("[data-screen]"), { x: 0, opacity: 0 });
    gsap.set(screen(1), { opacity: 1 });
    gsap.set(all("[data-digit], [data-confirmed], [data-check], [data-sent], [data-tap], [data-tabs]"), { opacity: 0 });
    gsap.set(one("[data-actions]"), { opacity: 1 });
    gsap.set(one("[data-notice]"), { y: -100 });
    gsap.set(one("[data-doc-on]"), { opacity: 0 });
    gsap.set(one("[data-caret]"), { opacity: 1, x: 0 });
  };

  const entrance = gsap.timeline({ defaults: { ease: SETTLE } });
  entrance.from(one("[data-device]"), { y: 14, opacity: 0, duration: 0.8 });

  const loop = gsap.timeline({ repeat: -1, onRepeat: reset });
  reset();
  // 1. Sign in with the code from the e-mail, no password.
  CODE.forEach((_, i) => {
    loop
      .to(one(`[data-digit="${i}"]`), { opacity: 1, duration: 0.15 }, 0.4 + i * 0.25)
      .to(one("[data-caret]"), { x: (i + 1) * 26, duration: 0.15 }, 0.4 + i * 0.25);
  });
  loop.to(one("[data-caret]"), { opacity: 0, duration: 0.1 }, 1.95);
  // 2. Home: confirm the next appointment.
  slide(1, 2, 2.3);
  loop.to(one("[data-tabs]"), { opacity: 1, duration: 0.4 }, 2.4);
  tap(X0 + 32, 172, 3.4);
  loop
    .to(one("[data-actions]"), { opacity: 0, duration: 0.25 }, 3.6)
    .to(one("[data-confirmed]"), { opacity: 1, duration: 0.3 }, 3.7);
  // 3. The pre-visit questionnaire, sent to the practice.
  tap(X0 + 80, 222, 4.7);
  slide(2, 3, 5.0);
  QUESTIONS.forEach((_, i) => {
    loop.to(one(`[data-check="${i}"]`), { opacity: 1, duration: 0.2 }, 6.0 + i * 0.5);
  });
  tap(X0 + CW / 2, 278, 7.6);
  loop.to(one("[data-sent]"), { opacity: 1, duration: 0.3 }, 7.9);
  // 4. "You have a new document": the record shows what the doctor confirmed.
  slide(3, 4, 9.0);
  loop.to(one("[data-notice]"), { y: 0, duration: 0.5, ease: SETTLE }, 9.5);
  tap(X0 + 80, 70, 10.5);
  loop
    .to(one("[data-notice]"), { y: -100, duration: 0.4, ease: "power2.in" }, 10.8)
    .to(one("[data-doc-on]"), { opacity: 1, duration: 0.3 }, 11.0);
  // Back to the start for the next visit.
  slide(4, 1, 13.0);
  loop.to(one("[data-tabs]"), { opacity: 0, duration: 0.3 }, 13.0).set({}, {}, 14);
  return { entrance, loop };
}

function TabIcon({ i, x, y, color }: { i: number; x: number; y: number; color: string }) {
  const s = { fill: "none", stroke: color, strokeWidth: 1.2, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
  return (
    <g transform={`translate(${x} ${y})`} {...s}>
      {i === 0 && <path d="M-6 0 L0 -5.5 L6 0 V6 H-6Z M-2 6 V2 H2 V6" />}
      {i === 1 && <path d="M-6 -4 H6 V6 H-6Z M-6 -1 H6 M-3 -6 V-3 M3 -6 V-3" />}
      {i === 2 && <path d="M-6 -5 H6 V3 H-1 L-4 6 V3 H-6Z" />}
      {i === 3 && <path d="M0 -1 a3 3 0 1 0 0 -0.01 M-5.5 6 a5.5 4.5 0 0 1 11 0" />}
    </g>
  );
}

function Screen({ n, children }: { n: number; children: React.ReactNode }) {
  // Screen 2 (Acasă) is the static frame.
  return (
    <g data-screen={n} opacity={n === 2 ? 1 : 0}>
      {children}
    </g>
  );
}

export function PatientPhone() {
  const ref = React.useRef<SVGSVGElement>(null);
  useIllustrationLoop(ref, build);
  const clip = `nm-phone-${React.useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const tabs = [
    { ro: "Acasă", en: "Home" },
    { ro: "Programări", en: "Bookings" },
    { ro: "Mesaje", en: "Messages" },
    { ro: "Profil", en: "Profile" },
  ];

  return (
    <svg
      ref={ref}
      aria-hidden
      data-nm-loop
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      className="mx-auto block max-w-80 overflow-visible"
    >
      <defs>
        <clipPath id={clip}>
          <rect x={SCREEN.x} y={SCREEN.y} width={SCREEN.w} height={SCREEN.h} rx={SCREEN.r} />
        </clipPath>
      </defs>

      <g data-device>
        {/* The device: side buttons, the series' indigo shadow, the body. */}
        <g fill="var(--lp-ink)">
          <rect x={1} y={80} width={3} height={22} rx={1} />
          <rect x={1} y={112} width={3} height={38} rx={1} />
          <rect x={1} y={158} width={3} height={38} rx={1} />
          <rect x={206} y={128} width={3} height={60} rx={1} />
        </g>
        <rect x={13} y={13} width={200} height={430} rx={36} fill="var(--lp-primary)" />
        <rect x={5} y={5} width={200} height={430} rx={36} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={2} />
        <rect x={SCREEN.x} y={SCREEN.y} width={SCREEN.w} height={SCREEN.h} rx={SCREEN.r} fill="none" stroke="var(--lp-hairline)" strokeWidth={1} />

        <g clipPath={`url(#${clip})`}>
          {/* 1. Sign in with the code sent by e-mail. */}
          <Screen n={1}>
            <text x={X0} y={92} style={INTER} fill="var(--lp-ink)">
              <BiT ro="Intrați în cont" en="Sign in" />
            </text>
            <text x={X0} y={112} style={BODY} fill="var(--lp-muted)">
              <BiT ro="Am trimis un cod de conectare" en="We sent a sign-in code" />
            </text>
            <text x={X0} y={124} style={BODY} fill="var(--lp-muted)">
              <BiT ro="la maria@…" en="to maria@…" />
            </text>
            {CODE.map((d, i) => (
              <g key={i}>
                <rect x={X0 + i * 26} y={142} width={20} height={28} rx={3} fill="none" stroke="var(--lp-ink)" strokeWidth={1} />
                <text data-digit={i} x={X0 + 10 + i * 26} y={161} style={{ ...INTER, fontSize: "12px" }} fill="var(--lp-ink)" textAnchor="middle">
                  {d}
                </text>
              </g>
            ))}
            <rect data-caret x={X0 + 4} y={148} width={1.5} height={16} fill="var(--lp-primary)" />
            <text x={X0} y={194} style={LABEL} fill="var(--lp-muted)">
              <BiT ro="FĂRĂ PAROLĂ" en="NO PASSWORD" />
            </text>
          </Screen>

          {/* 2. Acasă: the next appointment, what's left to fill in, the record. */}
          <Screen n={2}>
            <text x={X0} y={84} style={INTER} fill="var(--lp-ink)">
              <BiT ro="Bună ziua, Maria" en="Hello, Maria" />
            </text>
            <rect x={X0} y={98} width={CW} height={92} rx={6} fill="none" stroke="var(--lp-ink)" strokeWidth={1} />
            <text x={X0 + 10} y={115} style={LABEL} fill="var(--lp-muted)">
              <BiT ro="URMĂTOAREA PROGRAMARE" en="NEXT APPOINTMENT" />
            </text>
            <text x={X0 + 10} y={131} style={{ ...BODY, fontSize: "9px", fontWeight: 600 }} fill="var(--lp-ink)">
              <BiT ro="Joi, 18:00 · dr. Ionescu" en="Thu, 6 pm · Dr. Ionescu" />
            </text>
            <text x={X0 + 10} y={144} style={LABEL} fill="var(--lp-muted)">
              <BiT ro="CABINETUL POPESCU" en="POPESCU PRACTICE" />
            </text>
            <g data-actions>
              {[
                { ro: "CONFIRM", en: "CONFIRM", w: 44, fill: true },
                { ro: "MUT", en: "MOVE", w: 40 },
                { ro: "ANULEZ", en: "CANCEL", w: 46 },
              ].map((b, i, arr) => {
                const x = X0 + 10 + arr.slice(0, i).reduce((a, c) => a + c.w + 4, 0);
                return (
                  <g key={b.ro}>
                    <rect x={x} y={162} width={b.w} height={20} rx={3} fill={b.fill ? "var(--lp-primary)" : "none"} stroke={b.fill ? "none" : "var(--lp-ink)"} strokeWidth={1} />
                    <text x={x + b.w / 2} y={175} style={LABEL} fill={b.fill ? "#fff" : "var(--lp-ink)"} textAnchor="middle">
                      <BiT ro={b.ro} en={b.en} />
                    </text>
                  </g>
                );
              })}
            </g>
            <g data-confirmed opacity={0}>
              <rect x={X0 + 10} y={162} width={CW - 20} height={20} rx={3} fill="var(--lp-ink)" />
              <text x={X0 + CW / 2} y={175} style={LABEL} fill="var(--lp-bg)" textAnchor="middle">
                <BiT ro="CONFIRMATĂ ✓" en="CONFIRMED ✓" />
              </text>
            </g>
            <rect x={X0} y={204} width={CW} height={34} rx={6} fill="var(--lp-panel)" />
            <text x={X0 + 10} y={219} style={BODY} fill="var(--lp-ink)">
              <BiT ro="De completat: chestionarul" en="To fill in: the pre-visit" />
            </text>
            <text x={X0 + 10} y={230} style={BODY} fill="var(--lp-ink)">
              <BiT ro="dinaintea vizitei" en="questionnaire" />
            </text>
            <rect x={X0} y={246} width={CW} height={34} rx={6} fill="var(--lp-panel)" />
            <text x={X0 + 10} y={261} style={BODY} fill="var(--lp-ink)">
              <BiT ro="Fișa: sumarul vizitei," en="Record: visit summary," />
            </text>
            <text x={X0 + 10} y={272} style={BODY} fill="var(--lp-ink)">
              <BiT ro="rețeta, analizele" en="prescription, labs" />
            </text>
          </Screen>

          {/* 3. The questionnaire, filled in at home. */}
          <Screen n={3}>
            <text x={X0} y={70} style={LABEL} fill="var(--lp-primary)">
              <BiT ro="‹ ACASĂ" en="‹ HOME" />
            </text>
            <text x={X0} y={92} style={INTER} fill="var(--lp-ink)">
              <BiT ro="Chestionar" en="Questionnaire" />
            </text>
            <text x={X0} y={106} style={BODY} fill="var(--lp-muted)">
              <BiT ro="înaintea vizitei de joi" en="before Thursday's visit" />
            </text>
            {QUESTIONS.map((q, i) => {
              const y = 132 + i * 40;
              return (
                <g key={i}>
                  <text x={X0} y={y} style={BODY} fill="var(--lp-ink)">
                    <BiT ro={q.ro} en={q.en} />
                  </text>
                  {[0, 1].map((k) => (
                    <g key={k}>
                      <rect x={X0 + k * 46} y={y + 7} width={12} height={12} rx={2} fill="none" stroke="var(--lp-ink)" strokeWidth={1} />
                      <text x={X0 + 18 + k * 46} y={y + 16.5} style={BODY} fill="var(--lp-soft)">
                        {k === 0 ? <BiT ro="Da" en="Yes" /> : <BiT ro="Nu" en="No" />}
                      </text>
                    </g>
                  ))}
                  {/* The answer: yes for the first two, no for the allergies. */}
                  <rect data-check={i} x={X0 + 2 + (i === 2 ? 46 : 0)} y={y + 9} width={8} height={8} rx={1} fill="var(--lp-primary)" />
                </g>
              );
            })}
            <rect x={X0} y={264} width={CW} height={26} rx={4} fill="var(--lp-primary)" />
            <text x={X0 + CW / 2} y={280} style={LABEL} fill="#fff" textAnchor="middle">
              <BiT ro="TRIMITEȚI" en="SEND" />
            </text>
            <g data-sent>
              <rect x={X0} y={300} width={CW} height={24} rx={4} fill="var(--lp-ink)" />
              <text x={X0 + CW / 2} y={315} style={LABEL} fill="var(--lp-bg)" textAnchor="middle">
                <BiT ro="TRIMIS LA CABINET ✓" en="SENT TO THE PRACTICE ✓" />
              </text>
            </g>
          </Screen>

          {/* 4. The record: what the doctor confirmed, never in the e-mail. */}
          <Screen n={4}>
            <text x={X0} y={120} style={INTER} fill="var(--lp-ink)">
              <BiT ro="Fișa mea" en="My record" />
            </text>
            {DOCS.map((d, i) => {
              const y = 134 + i * 44;
              return (
                <g key={i}>
                  <rect x={X0} y={y} width={CW} height={36} rx={6} fill="var(--lp-panel)" />
                  {i === 0 && <rect data-doc-on x={X0} y={y} width={CW} height={36} rx={6} fill="var(--lp-surface)" stroke="var(--lp-primary)" strokeWidth={1} />}
                  <text x={X0 + 10} y={y + 16} style={BODY} fill="var(--lp-ink)">
                    <BiT ro={d.ro} en={d.en} />
                  </text>
                  {d.sro && (
                    <text x={X0 + 10} y={y + 28} style={LABEL} fill="var(--lp-muted)">
                      <BiT ro={d.sro} en={d.sen} />
                    </text>
                  )}
                </g>
              );
            })}
          </Screen>

          {/* The push notification: the e-mail and the push only say there is something new. */}
          <g data-notice transform="translate(0 -100)">
            <rect x={16} y={48} width={178} height={44} rx={10} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1} />
            <rect x={24} y={56} width={14} height={14} rx={3} fill="var(--lp-primary)" />
            <text x={44} y={64} style={LABEL} fill="var(--lp-muted)">
              <BiT ro="NEURALMED · ACUM" en="NEURALMED · NOW" />
            </text>
            <text x={44} y={79} style={{ ...BODY, fontWeight: 600 }} fill="var(--lp-ink)">
              <BiT ro="Aveți un document nou" en="You have a new document" />
            </text>
          </g>

          {/* The portal's tab bar. */}
          <g data-tabs>
            <line x1={16} y1={374} x2={194} y2={374} stroke="var(--lp-hairline)" strokeWidth={1} />
            {tabs.map((t, i) => {
              const x = 38 + i * 45;
              const color = i === 0 ? "var(--lp-primary)" : "var(--lp-muted)";
              return (
                <g key={t.ro}>
                  <TabIcon i={i} x={x} y={388} color={color} />
                  <text x={x} y={408} style={{ ...LABEL, fontSize: "7px", letterSpacing: 0 }} fill={color} textAnchor="middle">
                    <BiT ro={t.ro} en={t.en} />
                  </text>
                </g>
              );
            })}
          </g>

          <g data-tap-at>
            <circle data-tap cx={0} cy={0} r={11} fill="var(--lp-primary)" fillOpacity={0.18} stroke="var(--lp-primary)" strokeWidth={1} opacity={0} />
          </g>
        </g>

        {/* Dynamic Island, status bar, home indicator. */}
        <rect x={76} y={21} width={58} height={17} rx={8.5} fill="var(--lp-ink-deep)" />
        <text x={34} y={33} style={{ ...BODY, fontSize: "9px", fontWeight: 600 }} fill="var(--lp-ink)">9:41</text>
        <g fill="var(--lp-ink)">
          <rect x={146} y={28} width={2} height={5} />
          <rect x={149} y={26} width={2} height={7} />
          <rect x={152} y={24} width={2} height={9} />
        </g>
        <path d="M159 28 a6 6 0 0 1 9 0 M161 30.5 a3 3 0 0 1 5 0" fill="none" stroke="var(--lp-ink)" strokeWidth={1.2} />
        <rect x={171} y={25} width={15} height={8} rx={2} fill="none" stroke="var(--lp-ink)" strokeWidth={1} />
        <rect x={172.5} y={26.5} width={10} height={5} rx={1} fill="var(--lp-ink)" />
        <rect x={75} y={420} width={60} height={4} rx={2} fill="var(--lp-ink)" />
      </g>
    </svg>
  );
}
