"use client";

import * as React from "react";
import { gsap } from "gsap";

import { MorphingLogo } from "@/components/brand/morphing-logo";
import { BiT } from "@/components/features/landing/primitives";

import { blankText, ChunkedText, writeOn } from "./chunked-text";
import { MONO, SETTLE, SMALL, TRAVEL, useIllustrationLoop } from "./use-illustration-loop";

// Assistant «Acționez» (section 04): "I propose, you confirm". You ask to move
// an appointment; the assistant walks the week for the first free slot and
// shows the move as a dashed ghost plus a «Reprogramare propusă» card
// (ConfirmCard.tsx). Nothing changes until the click: «Confirmă» moves the
// appointment and the patient gets the change e-mail; the second pass presses
// «Renunță» and the week stays as it was. The markup is the proposal moment,
// which is also the reduced-motion view.

type Pt = { x: number; y: number };
type Box = Pt & { w: number; h: number };
type Layout = {
  w: number;
  h: number;
  cmd: Box;
  cal: Box & { gutter: number; colW: number; rowTop: number; pitch: number; blockH: number };
  card: Box & { name: Pt; route: Pt; wait: Pt; ok: Box; no: Box };
  mail: Box;
  caption: Pt;
  cursorStart: Pt;
};

const DAYS = [
  { ro: "MAR · AZI", en: "TUE · TODAY" },
  { ro: "MIE", en: "WED" },
  { ro: "JOI", en: "THU" },
];
const TIMES = ["09:00", "11:00", "13:00", "14:30", "16:00"];
const BUSY: [number, number][] = [
  [0, 0], [0, 1], [0, 2], [0, 4],
  [1, 0], [1, 1], [1, 2], [1, 3], [1, 4],
  [2, 0],
];
const FROM: [number, number] = [0, 3]; // Ionescu, today 14:30
const TO: [number, number] = [2, 1]; // the first free slot: Thursday 11:00
// The search walks forward from the appointment, slot by slot.
const SCAN: [number, number][] = [[0, 4], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [2, 0], [2, 1]];

const WIDE: Layout = {
  w: 520,
  h: 332,
  cmd: { x: 10, y: 10, w: 320, h: 42 },
  cal: { x: 10, y: 68, w: 318, h: 236, gutter: 46, colW: 90, rowTop: 122, pitch: 36, blockH: 24 },
  card: {
    x: 344,
    y: 68,
    w: 166,
    h: 180,
    name: { x: 356, y: 120 },
    route: { x: 356, y: 140 },
    wait: { x: 356, y: 160 },
    ok: { x: 356, y: 176, w: 142, h: 28 },
    no: { x: 356, y: 212, w: 142, h: 28 },
  },
  mail: { x: 344, y: 268, w: 166, h: 36 },
  caption: { x: 260, y: 326 },
  cursorStart: { x: 512, y: 300 },
};
// Phones: command, the week, then the card with its buttons on the right.
const TALL: Layout = {
  w: 300,
  h: 466,
  cmd: { x: 0, y: 8, w: 300, h: 40 },
  cal: { x: 0, y: 60, w: 300, h: 214, gutter: 38, colW: 87, rowTop: 114, pitch: 32, blockH: 22 },
  card: {
    x: 0,
    y: 290,
    w: 300,
    h: 106,
    name: { x: 12, y: 336 },
    route: { x: 12, y: 354 },
    wait: { x: 12, y: 374 },
    ok: { x: 176, y: 322, w: 112, h: 26 },
    no: { x: 176, y: 354, w: 112, h: 26 },
  },
  mail: { x: 0, y: 410, w: 300, h: 32 },
  caption: { x: 150, y: 460 },
  cursorStart: { x: 296, y: 440 },
};

const cellOf = (cal: Layout["cal"], [col, row]: [number, number]) => ({
  x: cal.x + cal.gutter + col * cal.colW + 6,
  y: cal.rowTop + row * cal.pitch,
  w: cal.colW - 12,
  h: cal.blockH,
});
const LABEL = { ...SMALL, fontSize: "9px" } as const;
const BLOCK_TEXT = { ...LABEL, letterSpacing: 0 } as const;
const STATUS = { ...SMALL, fontSize: "8.5px" } as const;

function makeBuild(layout: Layout) {
  const from = cellOf(layout.cal, FROM);
  const to = cellOf(layout.cal, TO);
  const { ok, no } = layout.card;
  const aim = (b: Box) => ({ x: b.x + b.w * 0.72, y: b.y + b.h * 0.45 });

  return (svg: SVGSVGElement) => {
    const q = gsap.utils.selector(svg);
    const one = (sel: string) => svg.querySelector<SVGElement>(sel)!;
    const path = (name: string) => svg.querySelector<SVGPathElement>(`[data-line="${name}"]`)!;
    const cursor = one("[data-cursor]");
    const pk = one("[data-pk]");

    const reset = () => {
      gsap.set(q("[data-ghost], [data-arc], [data-card], [data-mail-line], [data-mover], [data-scan], [data-head='ok'], [data-head='no'], [data-head-ok-bg], [data-done], [data-sel], [data-pk]"), { opacity: 0 });
      gsap.set(q("[data-head='prop'], [data-btn], [data-wait], [data-appt]"), { opacity: 1 });
      gsap.set(one("[data-mail]"), { opacity: 0.35 });
      gsap.set(one("[data-card]"), { x: 10 });
      gsap.set(one("[data-mover]"), { x: 0, y: 0 });
      gsap.set(cursor, { ...layout.cursorStart, opacity: 0 });
      blankText(one("[data-cmd-text]"));
    };
    reset();

    const entrance = gsap.timeline({ defaults: { ease: SETTLE } });
    entrance
      .from(one("[data-cal]"), { y: 10, opacity: 0, duration: 0.7 })
      .from(q("[data-busy]"), { opacity: 0, duration: 0.4, stagger: 0.04 }, 0.25)
      .from(one("[data-appt]"), { opacity: 0, y: 4, duration: 0.5 }, 0.55)
      .from(q("[data-frame]"), { y: 6, opacity: 0, duration: 0.55, stagger: 0.12 }, 0.5);

    const loop = gsap.timeline({ repeat: -1, onRepeat: reset });
    // 1. You ask; I mark the appointment and walk the week for a free slot.
    writeOn(loop, one("[data-cmd-text]"), 0.1, 0.024);
    loop.to(one("[data-sel]"), { opacity: 1, duration: 0.3 }, 0.95);
    const scan = one("[data-scan]");
    SCAN.forEach((c, i) => {
      const cell = cellOf(layout.cal, c);
      const at = 1.15 + i * 0.16;
      if (i === 0) loop.set(scan, { x: cell.x - from.x, y: cell.y - from.y }, at).to(scan, { opacity: 1, duration: 0.15 }, at);
      else loop.to(scan, { x: cell.x - from.x, y: cell.y - from.y, duration: 0.12, ease: "power1.inOut" }, at);
    });
    // 2. I propose: the ghost in the free slot, the card waiting for you.
    loop
      .to(scan, { opacity: 0, duration: 0.2 }, 2.55)
      .fromTo(one("[data-ghost]"), { opacity: 0, scale: 0.92, transformOrigin: "50% 50%" }, { opacity: 1, scale: 1, duration: 0.4, ease: SETTLE }, 2.5)
      .to(one("[data-arc]"), { opacity: 1, duration: 0.4 }, 2.6)
      .to(pk, { opacity: 1, duration: 0.08 }, 2.65)
      .to(pk, { motionPath: { path: path("arc"), align: path("arc"), alignOrigin: [0.5, 0.5] }, duration: 0.55, ease: TRAVEL }, 2.65)
      .to(pk, { opacity: 0, duration: 0.08 }, 3.15)
      .to(one("[data-card]"), { x: 0, opacity: 1, duration: 0.5, ease: SETTLE }, 2.95)
      .to(one("[data-mail-line]"), { opacity: 1, duration: 0.4 }, 3.1);
    // 3. You confirm: the appointment moves, the patient gets the e-mail.
    loop
      .to(cursor, { opacity: 1, duration: 0.2 }, 3.55)
      .to(cursor, { ...aim(ok), duration: 0.6, ease: SETTLE }, 3.55)
      .to(one("[data-btn='ok']"), { scale: 0.96, transformOrigin: "50% 50%", duration: 0.1, yoyo: true, repeat: 1 }, 4.25)
      .to(q("[data-appt], [data-sel]"), { opacity: 0, duration: 0.2 }, 4.45)
      .set(one("[data-mover]"), { opacity: 1 }, 4.45)
      .to(one("[data-mover]"), { x: to.x - from.x, duration: 0.8, ease: TRAVEL }, 4.45)
      .to(one("[data-mover]"), { y: to.y - from.y, duration: 0.8, ease: "power1.inOut" }, 4.45)
      .to(q("[data-ghost], [data-arc]"), { opacity: 0, duration: 0.25 }, 5.1)
      .to(q("[data-head='prop'], [data-btn], [data-wait]"), { opacity: 0, duration: 0.25 }, 5.3)
      .to(q("[data-head='ok'], [data-head-ok-bg], [data-done='ok']"), { opacity: 1, duration: 0.25 }, 5.55)
      .to(cursor, { opacity: 0, duration: 0.3 }, 5.4)
      .to(pk, { opacity: 1, duration: 0.08 }, 5.55)
      .to(pk, { motionPath: { path: path("mail"), align: path("mail"), alignOrigin: [0.5, 0.5] }, duration: 0.35, ease: TRAVEL }, 5.55)
      .to(pk, { opacity: 0, duration: 0.08 }, 5.86)
      .to(one("[data-mail]"), { opacity: 1, duration: 0.3 }, 5.85);
    // 4. Second pass: the same proposal, and you cancel. Nothing changes.
    loop
      .to(q("[data-mover], [data-head='ok'], [data-head-ok-bg], [data-done='ok']"), { opacity: 0, duration: 0.35 }, 7.2)
      .to(one("[data-mail]"), { opacity: 0.35, duration: 0.35 }, 7.2)
      .to(q("[data-appt], [data-sel], [data-ghost], [data-arc], [data-head='prop'], [data-btn], [data-wait]"), { opacity: 1, duration: 0.35 }, 7.55)
      .set(cursor, layout.cursorStart, 7.4)
      .to(cursor, { opacity: 1, duration: 0.2 }, 7.8)
      .to(cursor, { ...aim(no), duration: 0.6, ease: SETTLE }, 7.8)
      .to(one("[data-btn='no']"), { scale: 0.96, transformOrigin: "50% 50%", duration: 0.1, yoyo: true, repeat: 1 }, 8.5)
      .to(q("[data-ghost], [data-arc]"), { opacity: 0, duration: 0.4 }, 8.7)
      .to(q("[data-head='prop'], [data-btn], [data-wait]"), { opacity: 0, duration: 0.25 }, 8.75)
      .to(q("[data-head='no'], [data-done='no']"), { opacity: 1, duration: 0.25 }, 9.0)
      .to(cursor, { opacity: 0, duration: 0.3 }, 8.9)
      .to(one("[data-sel]"), { opacity: 0, duration: 0.8 }, 9.4)
      // Clear for the next request.
      .to(q("[data-card], [data-mail-line], [data-cmd-text]"), { opacity: 0, duration: 0.4 }, 11.2)
      .set(one("[data-cmd-text]"), { opacity: 1 }, 12)
      .set({}, {}, 12);
    return { entrance, loop };
  };
}

function Block({ b, tone }: { b: Box; tone: "appt" | "ghost" | "moved" }) {
  const stroke = tone === "appt" ? "var(--lp-ink)" : tone === "ghost" ? "var(--lp-primary)" : "none";
  const fill = tone === "moved" ? "var(--lp-primary)" : tone === "ghost" ? "var(--lp-primary)" : "var(--lp-surface)";
  return (
    <>
      <rect
        x={b.x}
        y={b.y}
        width={b.w}
        height={b.h}
        fill={fill}
        fillOpacity={tone === "ghost" ? 0.07 : 1}
        stroke={stroke}
        strokeWidth={tone === "appt" ? 1.5 : 1}
        strokeDasharray={tone === "ghost" ? "3 3" : undefined}
      />
      <text
        x={b.x + 8}
        y={b.y + b.h / 2 + 3}
        style={BLOCK_TEXT}
        fill={tone === "moved" ? "#fff" : tone === "ghost" ? "var(--lp-primary)" : "var(--lp-ink)"}
      >
        M. IONESCU
      </text>
    </>
  );
}

function Scene({ layout, className }: { layout: Layout; className: string }) {
  const ref = React.useRef<SVGSVGElement>(null);
  const build = React.useMemo(() => makeBuild(layout), [layout]);
  useIllustrationLoop(ref, build);
  const { cmd, cal, card, mail } = layout;
  const { ok, no } = card;
  const from = cellOf(cal, FROM);
  const to = cellOf(cal, TO);
  const arc = `M${from.x + from.w} ${from.y + from.h / 2} C${from.x + from.w + 56} ${from.y + from.h / 2} ${to.x - 52} ${to.y + to.h / 2} ${to.x} ${to.y + to.h / 2}`;
  const mailX = card.x + card.w / 2;
  const btnText = { ...MONO, letterSpacing: ".05em" } as const;

  return (
    <svg
      ref={ref}
      aria-hidden
      data-nm-loop
      data-nm-act
      viewBox={`0 0 ${layout.w} ${layout.h}`}
      width="100%"
      className={`block overflow-visible ${className}`}
    >
      {/* Your request. */}
      <g data-frame>
        <rect x={cmd.x} y={cmd.y} width={cmd.w} height={cmd.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <MorphingLogo size={24} color="var(--lp-primary)" x={cmd.x + 10} y={cmd.y + cmd.h / 2 - 12} />
        <text
          data-cmd-text
          x={cmd.x + 44}
          y={cmd.y + cmd.h / 2 + 3.5}
          style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", whiteSpace: "pre" }}
          fill="var(--lp-ink)"
        >
          <ChunkedText ro="Mută-l pe Ionescu de la 14:30." en="Move Ionescu from 14:30." by="char" />
        </text>
      </g>

      {/* Your week. */}
      <g data-cal>
        <rect x={cal.x} y={cal.y} width={cal.w} height={cal.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <rect x={cal.x} y={cal.y} width={cal.w} height={24} fill="var(--lp-ink)" />
        <text x={cal.x + 12} y={cal.y + 16} style={LABEL} fill="var(--lp-bg)">
          <BiT ro="AGENDA DVS." en="YOUR SCHEDULE" />
        </text>
        {DAYS.map((d, i) => {
          const x = cal.x + cal.gutter + i * cal.colW;
          return (
            <g key={d.ro}>
              <line x1={x} y1={cal.y + 28} x2={x} y2={cal.y + cal.h} stroke="var(--lp-hairline)" strokeWidth={1} />
              <text x={x + 8} y={cal.rowTop - 12} style={LABEL} fill={i === 0 ? "var(--lp-ink)" : "var(--lp-muted)"}>
                <BiT ro={d.ro} en={d.en} />
              </text>
            </g>
          );
        })}
        {TIMES.map((t, r) => (
          <text key={t} x={cal.x + 8} y={cal.rowTop + r * cal.pitch + cal.blockH / 2 + 3} style={BLOCK_TEXT} fill="var(--lp-muted)">
            {t}
          </text>
        ))}
      </g>
      {BUSY.map((c) => {
        const b = cellOf(cal, c);
        return <rect key={c.join()} data-busy x={b.x} y={b.y} width={b.w} height={b.h} fill="var(--lp-panel)" />;
      })}

      {/* The move as a proposal: a dashed ghost in the first free slot. */}
      <path data-arc data-line="arc" d={arc} fill="none" stroke="var(--lp-primary)" strokeWidth={1} strokeDasharray="3 4" />
      <g data-ghost>
        <Block b={to} tone="ghost" />
      </g>
      <rect data-scan x={from.x - 3} y={from.y - 3} width={from.w + 6} height={from.h + 6} fill="none" stroke="var(--lp-primary)" strokeWidth={1.5} opacity={0} />
      <rect data-sel x={from.x - 3} y={from.y - 3} width={from.w + 6} height={from.h + 6} fill="none" stroke="var(--lp-primary)" strokeWidth={1} />
      <g data-appt>
        <Block b={from} tone="appt" />
      </g>
      <g data-mover opacity={0}>
        <Block b={from} tone="moved" />
      </g>

      {/* The card: nothing happens until you press. */}
      <path data-line="mail" data-mail-line d={`M${mailX} ${card.y + card.h} L${mailX} ${mail.y}`} fill="none" stroke="var(--lp-ink)" strokeWidth={1} strokeDasharray="3 4" />
      <g data-card>
        <rect x={card.x} y={card.y} width={card.w} height={card.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1.5} />
        <rect x={card.x} y={card.y} width={card.w} height={26} fill="var(--lp-ink)" />
        <rect data-head-ok-bg x={card.x} y={card.y} width={card.w} height={26} fill="var(--lp-primary)" opacity={0} />
        <text data-head="prop" x={card.x + 12} y={card.y + 17} style={LABEL} fill="var(--lp-bg)">
          <BiT ro="REPROGRAMARE PROPUSĂ" en="PROPOSED RESCHEDULE" />
        </text>
        <text data-head="ok" x={card.x + 12} y={card.y + 17} style={LABEL} fill="#fff" opacity={0}>
          <BiT ro="CONFIRMAT ✓" en="CONFIRMED ✓" />
        </text>
        <text data-head="no" x={card.x + 12} y={card.y + 17} style={LABEL} fill="var(--lp-bg)" opacity={0}>
          <BiT ro="RENUNȚAT" en="CANCELLED" />
        </text>
        <text x={card.name.x} y={card.name.y} style={{ fontFamily: "var(--font-inter)", fontSize: "15px", fontWeight: 600 }} fill="var(--lp-ink)">
          M. Ionescu
        </text>
        <text x={card.route.x} y={card.route.y} style={{ fontFamily: "var(--font-geist-mono)", fontSize: "10px" }} fill="var(--lp-soft)">
          <BiT ro="MAR 14:30 → JOI 11:00" en="TUE 14:30 → THU 11:00" />
        </text>
        <text data-wait x={card.wait.x} y={card.wait.y} style={STATUS} fill="var(--lp-muted)">
          <BiT ro="AȘTEAPTĂ CONFIRMAREA DVS." en="WAITING FOR YOUR OK" />
        </text>
        <text data-done="ok" x={card.wait.x} y={card.wait.y} style={STATUS} fill="var(--lp-primary)" opacity={0}>
          <BiT ro="CALENDAR ACTUALIZAT" en="CALENDAR UPDATED" />
        </text>
        <text data-done="no" x={card.wait.x} y={card.wait.y} style={STATUS} fill="var(--lp-muted)" opacity={0}>
          <BiT ro="NIMIC NU S-A SCHIMBAT" en="NOTHING CHANGED" />
        </text>
        <g data-btn="ok">
          <rect data-btn-fill x={ok.x} y={ok.y} width={ok.w} height={ok.h} fill="var(--lp-primary)" className="transition-[fill] duration-200" />
          <text x={ok.x + ok.w / 2} y={ok.y + ok.h / 2 + 3.5} style={btnText} fill="#fff" textAnchor="middle">
            <BiT ro="CONFIRMĂ" en="CONFIRM" />
          </text>
        </g>
        <g data-btn="no">
          <rect x={no.x} y={no.y} width={no.w} height={no.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1} />
          <text x={no.x + no.w / 2} y={no.y + no.h / 2 + 3.5} style={btnText} fill="var(--lp-ink)" textAnchor="middle">
            <BiT ro="RENUNȚĂ" en="CANCEL" />
          </text>
        </g>
      </g>

      {/* The patient's change e-mail: sent only after you confirm. */}
      <g data-mail opacity={0.35}>
        <rect x={mail.x} y={mail.y} width={mail.w} height={mail.h} fill="var(--lp-surface)" stroke="var(--lp-ink)" strokeWidth={1} />
        <path
          d={`M${mail.x + 10} ${mail.y + mail.h / 2 - 6} h16 v12 h-16z M${mail.x + 10} ${mail.y + mail.h / 2 - 6} l8 6 8 -6`}
          fill="none"
          stroke="var(--lp-primary)"
          strokeWidth={1}
        />
        <text x={mail.x + 34} y={mail.y + mail.h / 2 + 3} style={LABEL} fill="var(--lp-ink)">
          <BiT ro="E-MAIL CĂTRE PACIENT" en="E-MAIL TO THE PATIENT" />
        </text>
      </g>

      <text x={layout.caption.x} y={layout.caption.y} style={LABEL} fill="var(--lp-faint)" textAnchor="middle">
        <BiT ro="NIMIC NU SE SCHIMBĂ PÂNĂ NU APĂSAȚI „CONFIRMĂ”" en="NOTHING CHANGES UNTIL YOU PRESS “CONFIRM”" />
      </text>

      <rect data-pk x={0} y={0} width={7} height={7} fill="var(--lp-primary)" opacity={0} />
      {/* Your pointer, resting on «Confirmă» in the still frame. */}
      <path
        data-cursor
        transform={`translate(${ok.x + ok.w * 0.72} ${ok.y + ok.h * 0.45})`}
        d="M0 0 L0 16 L4.5 12 L7.5 18.5 L10 17.4 L7 11 L12.5 11 Z"
        fill="var(--lp-ink)"
        stroke="var(--lp-surface)"
        strokeWidth={1}
      />
    </svg>
  );
}

export function AssistantAct() {
  return (
    <>
      <Scene layout={WIDE} className="max-sm:hidden" />
      <Scene layout={TALL} className="sm:hidden" />
    </>
  );
}
