import * as React from "react";

import {
  arrowFor,
  autoSide,
  pct,
  targetBox,
  type Box,
  type Side,
} from "@/lib/docs/annotations";
import { SHOTS } from "@/lib/docs/shots.generated";

import { EcranFrame } from "./EcranFrame";

// An annotated screenshot (docs/plans/documentatie.md, "Annotated
// screenshots"). The image is a real capture of the app (scripts/docs/
// capture.ts, demo cabinet only); arrows, numbered markers and highlights are
// drawn over it from the target boxes recorded at capture time — so they stay
// sharp, follow the theme, and move with the UI when it is recaptured.
//
//   <Ecran id="programari/confirmare" alt="…">
//     <Sageata tinta="buton-confirma" eticheta="Apăsați Confirmă" />
//     <Marcaj tinta="banner-alerta" nr={1} eticheta="Alerta" />
//     <Zona tinta="dialog" />
//   </Ecran>
//
// The three children are markers only; Ecran reads their props.

type SageataProps = { tinta: string; eticheta: string; pozitie?: Side; distanta?: number };
type MarcajProps = { tinta: string; nr: number; eticheta?: string };
type ZonaProps = { tinta: string };

export function Sageata(props: SageataProps) {
  void props;
  return null;
}
export function Marcaj(props: MarcajProps) {
  void props;
  return null;
}
export function Zona(props: ZonaProps) {
  void props;
  return null;
}

// A label is centred on its arrow's start, except near an image edge: there
// it extends inward, so it is never cut off by the frame.
function labelTransform(fx: number, fy: number): string {
  const x = fx < 0.3 ? "-6px" : fx > 0.7 ? "calc(-100% + 6px)" : "-50%";
  const y = fy < 0.08 ? "-10%" : fy > 0.92 ? "-90%" : "-50%";
  return `translate(${x}, ${y})`;
}

// A numbered marker sits just left of its target, centred on it, so it does
// not cover the target's text; a target against the left image edge gets it
// just inside its left end instead.
function markerTransform(fx: number): string {
  return fx < 0.04 ? "translate(2px, -50%)" : "translate(calc(-100% - 3px), -50%)";
}

type Annotation =
  | { kind: "arrow"; box: Box; props: SageataProps }
  | { kind: "marker"; box: Box; props: MarcajProps }
  | { kind: "zone"; box: Box; props: ZonaProps };

export function Ecran({
  id,
  alt,
  legenda,
  children,
}: {
  id: string;
  alt: string;
  legenda?: string;
  children?: React.ReactNode;
}) {
  const shot = SHOTS[id];
  if (!shot) return <EcranInLucru alt={alt} legenda={legenda}>{children}</EcranInLucru>;

  const annotations: Annotation[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as { tinta: string };
    if (child.type === Sageata) {
      annotations.push({ kind: "arrow", box: targetBox(id, shot, props.tinta), props: props as SageataProps });
    } else if (child.type === Marcaj) {
      annotations.push({ kind: "marker", box: targetBox(id, shot, props.tinta), props: props as MarcajProps });
    } else if (child.type === Zona) {
      annotations.push({ kind: "zone", box: targetBox(id, shot, props.tinta), props: props as ZonaProps });
    }
  });

  const { width: W, height: H } = shot;
  const zones = annotations.filter((a) => a.kind === "zone");
  const arrows = annotations.flatMap((a) =>
    a.kind === "arrow"
      ? [{ a, geo: arrowFor(shot, a.box, a.props.pozitie ?? autoSide(shot, a.box), a.props.distanta) }]
      : [],
  );
  const markers = annotations.flatMap((a) => (a.kind === "marker" ? [a] : []));
  const maskId = `nm-zone-${id.replace(/[^a-z0-9]/gi, "-")}`;
  const headId = `nm-head-${id.replace(/[^a-z0-9]/gi, "-")}`;
  const src = (theme: "light" | "dark") => `/docs/img/${id}.${theme}.webp`;
  const hasDark = shot.themes.includes("dark");

  const overlay = (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pointer-events-none absolute inset-0 size-full"
        aria-hidden
      >
        <defs>
          <marker
            id={headId}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-primary)" />
          </marker>
          {zones.length > 0 ? (
            <mask id={maskId}>
              <rect width={W} height={H} fill="white" />
              {zones.map((z, i) => (
                <rect key={i} x={z.box.x - 6} y={z.box.y - 6} width={z.box.w + 12} height={z.box.h + 12} fill="black" />
              ))}
            </mask>
          ) : null}
        </defs>
        {zones.length > 0 ? (
          <>
            <rect width={W} height={H} fill="rgb(0 0 0 / 0.45)" mask={`url(#${maskId})`} />
            {zones.map((z, i) => (
              <rect
                key={i}
                x={z.box.x - 6}
                y={z.box.y - 6}
                width={z.box.w + 12}
                height={z.box.h + 12}
                fill="none"
                stroke="var(--color-primary)"
                strokeWidth={3}
              />
            ))}
          </>
        ) : null}
        {arrows.map(({ a, geo }, i) => (
          <g key={i}>
            <rect
              x={a.box.x - 4}
              y={a.box.y - 4}
              width={a.box.w + 8}
              height={a.box.h + 8}
              fill="none"
              stroke="var(--color-primary)"
              strokeWidth={3}
            />
            <path d={geo.path} fill="none" stroke="white" strokeWidth={7} strokeLinecap="round" opacity={0.9} />
            <path
              d={geo.path}
              fill="none"
              stroke="var(--color-primary)"
              strokeWidth={3.5}
              strokeLinecap="round"
              markerEnd={`url(#${headId})`}
            />
          </g>
        ))}
      </svg>
      {arrows.map(({ a, geo }, i) => (
        <span
          key={i}
          className="pointer-events-none absolute max-w-[40%] border border-primary bg-primary px-2 py-1 text-center font-mono text-[11px] font-medium leading-tight text-white sm:text-xs"
          style={{
            left: pct(geo.from.x, W),
            top: pct(geo.from.y, H),
            transform: labelTransform(geo.from.x / W, geo.from.y / H),
          }}
        >
          {a.props.eticheta}
        </span>
      ))}
      {markers.map((m, i) => (
        <span
          key={i}
          className="pointer-events-none absolute flex size-6 items-center justify-center border-2 border-white bg-primary font-mono text-xs font-bold text-white sm:size-7"
          style={{
            left: pct(m.box.x, W),
            top: pct(m.box.y + m.box.h / 2, H),
            transform: markerTransform(m.box.x / W),
          }}
        >
          {m.props.nr}
        </span>
      ))}
    </>
  );

  return (
    <figure className="not-prose my-6 grid gap-2">
      <EcranFrame alt={alt}>
        <div className="relative" style={{ aspectRatio: `${W} / ${H}` }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- static captures, sized by the frame */}
          <img src={src("light")} alt={alt} className={hasDark ? "block size-full dark:hidden" : "block size-full"} />
          {hasDark ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src("dark")} alt={alt} className="hidden size-full dark:block" />
          ) : null}
          {overlay}
        </div>
      </EcranFrame>
      {legenda || markers.some((m) => m.props.eticheta) ? (
        <figcaption className="grid gap-1 text-sm text-muted-foreground">
          {legenda ? <span>{legenda}</span> : null}
          {markers
            .filter((m) => m.props.eticheta)
            .sort((x, y) => x.props.nr - y.props.nr)
            .map((m) => (
              <span key={m.props.nr} className="flex items-start gap-2">
                <span className="flex size-5 shrink-0 items-center justify-center bg-primary font-mono text-[11px] font-bold text-white">
                  {m.props.nr}
                </span>
                <span>{m.props.eticheta}</span>
              </span>
            ))}
        </figcaption>
      ) : null}
    </figure>
  );
}

// Not captured yet (planned shot, scripts/docs/ecrane): a framed placeholder
// that still tells the reader what the screen shows and where to click, from
// the same annotations the capture will draw. docs:lint counts these.
function EcranInLucru({
  alt,
  legenda,
  children,
}: {
  alt: string;
  legenda?: string;
  children?: React.ReactNode;
}) {
  const notes: { nr: string; text: string }[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === Marcaj) {
      const p = child.props as MarcajProps;
      if (p.eticheta) notes.push({ nr: String(p.nr), text: p.eticheta });
    } else if (child.type === Sageata) {
      const p = child.props as SageataProps;
      notes.push({ nr: "→", text: p.eticheta });
    }
  });
  return (
    <figure className="not-prose my-6 grid gap-0 border border-dashed border-border-muted bg-surface-card">
      <div className="grid gap-2 px-5 py-6">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Captură de ecran în pregătire
        </p>
        <p className="text-sm text-foreground">{alt}</p>
        {notes.length > 0 ? (
          <ul className="grid gap-1.5 pt-1">
            {notes.map((n, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                <span className="flex h-5 min-w-5 shrink-0 items-center justify-center bg-primary px-1 font-mono text-[11px] font-bold text-white">
                  {n.nr}
                </span>
                <span>{n.text}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {legenda ? (
        <figcaption className="border-t border-dashed border-border-muted px-5 py-2 text-sm text-muted-foreground">
          {legenda}
        </figcaption>
      ) : null}
    </figure>
  );
}
