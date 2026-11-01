import * as React from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";

// Marketing primitives from the design artifact + DS spec (docs/design.md
// § Components): SectionChip (the "01 INTRO" motif), Stat, the arrow-prefix
// button as a Link, the dashed diagram frame with its corner bracket, and
// the bilingual copy helper. The landing is fixed-light (see landing.css),
// so colors are the DS palette literals, not the theme-flipping app tokens.

// Renders both languages; landing.css shows the one matching
// #nm-root[data-lang]. Keeps toggling CSS-only — no re-render, and GSAP
// splits survive.
export function Bi({ ro, en }: { ro: React.ReactNode; en: React.ReactNode }) {
  return (
    <>
      <span data-l="ro">{ro}</span>
      {/* lang: the document root is ro — mark the EN copy so screen
          readers switch pronunciation when it's the visible one. */}
      <span data-l="en" lang="en">
        {en}
      </span>
    </>
  );
}

// SVG flavor — inside <text>, spans are invalid; tspans carry data-l.
export function BiT({ ro, en }: { ro: string; en: string }) {
  return (
    <>
      <tspan data-l="ro">{ro}</tspan>
      <tspan data-l="en" lang="en">
        {en}
      </tspan>
    </>
  );
}

export function SectionChip({
  number,
  labelRo,
  labelEn,
}: {
  number: string;
  labelRo: string;
  labelEn: string;
}) {
  return (
    <span className="inline-flex h-7 items-stretch font-mono text-xs font-medium uppercase tracking-[0.04em]">
      <span className="flex items-center bg-(--lp-primary) px-2 text-white">
        {number}
      </span>
      <span className="flex items-center bg-(--lp-surface-deep) px-3 text-(--lp-ink)">
        <Bi ro={labelRo} en={labelEn} />
      </span>
    </span>
  );
}

export function Stat({
  value,
  labelRo,
  labelEn,
}: {
  value: string;
  labelRo: string;
  labelEn: string;
}) {
  return (
    <div className="relative border-t border-[#3d3b3b] pt-5">
      <span
        aria-hidden
        className="absolute -top-px left-0 h-3.5 w-3.5 border-t-2 border-l-2 border-(--lp-primary)"
      />
      <div className="font-sans text-5xl font-bold tracking-[-0.02em] text-white">
        {value}
      </div>
      <p className="mt-3 max-w-72 font-mono text-[13px] leading-relaxed text-(--lp-on-dark)">
        <Bi ro={labelRo} en={labelEn} />
      </p>
    </div>
  );
}

// DS button as a Link: mono uppercase, radius 0, and the signature `→`
// prefix that slides in on hover ("the arrow prefix reveals on hover").
export function ArrowLink({
  href,
  variant = "primary",
  block = false,
  className,
  children,
}: {
  href: string;
  variant?: "primary" | "light" | "ghost";
  block?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group inline-flex items-center justify-center gap-0 px-5 py-3 font-mono text-xs font-medium uppercase tracking-[0.04em] transition-colors duration-150 ease-out outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#005fcc]",
        variant === "primary" &&
          "bg-(--lp-primary) text-white hover:bg-(--lp-primary-hover) active:bg-(--lp-primary-active)",
        variant === "light" &&
          "bg-(--lp-surface) text-(--lp-ink) hover:bg-(--lp-panel) active:bg-(--lp-surface-deep)",
        variant === "ghost" &&
          "border border-(--lp-line) bg-(--lp-surface) text-(--lp-ink) hover:bg-(--lp-panel)",
        block && "flex w-full",
        className,
      )}
    >
      <span
        aria-hidden
        className="w-0 overflow-hidden opacity-0 transition-all duration-150 ease-out group-hover:w-5 group-hover:opacity-100"
      >
        →&nbsp;
      </span>
      {children}
    </Link>
  );
}

// The dashed diagram plate with its indigo corner bracket (DS § Shapes:
// corner-bracket markers, 2px L-strokes at the top-left).
export function DiagramFrame({
  children,
  enlarge = true,
}: {
  children: React.ReactNode;
  /** Off for artwork drawn to fill the plate itself (no 125% overscale). */
  enlarge?: boolean;
}) {
  return (
    <div className="relative border border-dashed border-(--lp-hairline) bg-(--lp-surface) p-7">
      <span
        aria-hidden
        className="absolute -top-px -left-px h-3.5 w-3.5 border-t-2 border-l-2 border-(--lp-primary)"
      />
      {/* Illustration rendered 25% larger than the plate, centered. Transform
          (not width) so the dashed frame keeps its size and only the artwork
          grows. */}
      <div className={enlarge ? "origin-center scale-125" : undefined}>{children}</div>
    </div>
  );
}
