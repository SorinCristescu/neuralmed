"use client";

import * as React from "react";
import Image from "next/image";
import { Check, Minus } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  ArrowLink,
  Bi,
  SectionChip,
} from "@/components/features/landing/primitives";

// Marketing building blocks layered on the landing primitives: the page
// opener, the screenshot placeholder (swapped for real captures later, by
// id), feature grid, step flow, FAQ, closing CTA band and the pricing
// comparison table. All bilingual through Bi; all theme-aware through the
// scoped --lp-* palette; all animated through the data-* reveal contract.

// Type scale. Headlines are full sentences, so the display size tops out at
// 64px (was 76px, which pushed the lead below the fold). Captions are
// sentence-case and ≥13px; uppercase is reserved for short LABELs.
export const H1 =
  "font-sans text-[clamp(38px,5.2vw,64px)] font-bold leading-[1.04] tracking-[-0.03em] text-(--lp-ink) text-balance";
export const H2 =
  "font-sans text-[clamp(30px,3.8vw,48px)] font-bold leading-[1.08] tracking-[-0.02em] text-(--lp-ink) text-balance";
export const H3 =
  "font-sans text-xl font-semibold leading-[1.3] tracking-[-0.01em] text-(--lp-ink)";
export const BODY = "font-mono text-[15px] leading-[1.7]";
export const SMALL = "font-mono text-sm leading-relaxed";
export const CAPTION = "font-mono text-[13px] leading-relaxed text-(--lp-faint)";
export const LABEL =
  "font-mono text-xs tracking-[0.06em] uppercase text-(--lp-faint)";

type BiText = { ro: React.ReactNode; en: React.ReactNode };

// ── Page opener ─────────────────────────────────────────────────────────────
export function PageHero({
  chip,
  title,
  lead,
  ctas,
  aside,
  center = false,
}: {
  chip: { number: string; ro: string; en: string };
  title: BiText;
  lead: BiText;
  ctas?: React.ReactNode;
  aside?: React.ReactNode;
  center?: boolean;
}) {
  return (
    <section
      data-reveal
      className={cn(
        "mx-auto max-w-300 px-8 pt-32 pb-16 md:pt-40",
        center && "text-center",
      )}
    >
      <div
        className={cn(
          "grid items-center gap-14",
          aside && "lg:grid-cols-[1.05fr_1fr]",
        )}
      >
        <div className={cn(center && "mx-auto flex flex-col items-center")}>
          <div data-rv className="mb-7">
            <SectionChip number={chip.number} labelRo={chip.ro} labelEn={chip.en} />
          </div>
          <h1 data-split className={cn(H1, "mb-6 max-w-240")}>
            <Bi {...title} />
          </h1>
          <p data-rv className={cn(BODY, "mb-8 max-w-150 text-(--lp-soft)")}>
            <Bi {...lead} />
          </p>
          {ctas && (
            <div
              data-rv
              className={cn("flex flex-wrap gap-3", center && "justify-center")}
            >
              {ctas}
            </div>
          )}
        </div>
        {aside}
      </div>
    </section>
  );
}

// ── Section scaffold ────────────────────────────────────────────────────────
export function Section({
  id,
  chip,
  title,
  lead,
  children,
  dark = false,
  className,
}: {
  id?: string;
  chip?: { number: string; ro: string; en: string };
  title?: BiText;
  lead?: BiText;
  children?: React.ReactNode;
  dark?: boolean;
  className?: string;
}) {
  return (
    <section
      id={id}
      data-reveal
      className={cn(
        "px-8 py-20 md:py-28",
        dark && "bg-ink text-white",
        className,
      )}
    >
      <div className="mx-auto max-w-300">
        {chip && (
          <div data-rv className="mb-7">
            <SectionChip number={chip.number} labelRo={chip.ro} labelEn={chip.en} />
          </div>
        )}
        {title && (
          <h2
            data-split
            className={cn(H2, "mb-5 max-w-200", dark && "text-white")}
          >
            <Bi {...title} />
          </h2>
        )}
        {lead && (
          <p
            data-rv
            className={cn(
              BODY,
              "mb-12 max-w-150",
              dark ? "text-(--lp-on-dark)" : "text-(--lp-soft)",
            )}
          >
            <Bi {...lead} />
          </p>
        )}
        {children}
      </div>
    </section>
  );
}

// ── Screenshot placeholder ──────────────────────────────────────────────────
// `id` names the capture we will drop in later ("dashboard/overview"). The
// frame draws faux chrome per device so the layout reads right today.
export function ScreenshotPlaceholder({
  id,
  caption,
  variant = "desktop",
  className,
}: {
  id: string;
  caption: BiText;
  variant?: "desktop" | "tablet" | "phone";
  className?: string;
}) {
  const aspect =
    variant === "desktop"
      ? "aspect-[16/10]"
      : variant === "tablet"
        ? "aspect-[4/3]"
        : "aspect-[9/18]";
  return (
    <figure
      data-pop
      data-tilt
      className={cn(
        "relative will-change-transform",
        variant === "phone" && "mx-auto w-full max-w-60",
        className,
      )}
    >
      <div
        className={cn(
          "relative overflow-hidden border border-dashed border-(--lp-hairline) bg-(--lp-surface)",
          variant === "phone" && "rounded-[28px] border-solid border-2 border-(--lp-line) p-2",
          variant === "tablet" && "rounded-xl border-solid border-2 border-(--lp-line) p-3",
        )}
      >
        <span
          aria-hidden
          className="absolute -top-px -left-px z-1 h-3.5 w-3.5 border-t-2 border-l-2 border-(--lp-primary)"
        />
        {variant === "desktop" && (
          <div className="flex h-7 items-center gap-1.5 border-b border-(--lp-hairline) bg-(--lp-panel) px-3">
            <span className="h-2 w-2 rounded-full bg-(--lp-hairline)" />
            <span className="h-2 w-2 rounded-full bg-(--lp-hairline)" />
            <span className="h-2 w-2 rounded-full bg-(--lp-hairline)" />
            <span className="ml-3 h-3 flex-1 max-w-60 bg-(--lp-surface-deep)" />
          </div>
        )}
        {variant === "phone" && (
          <div className="mx-auto mb-1 h-1.5 w-16 rounded-full bg-(--lp-line)" />
        )}
        <div
          className={cn(
            "relative flex items-center justify-center bg-(--lp-panel)",
            aspect,
            variant !== "desktop" && "rounded-lg",
          )}
          style={{
            backgroundImage:
              "radial-gradient(var(--lp-hairline) 1px, transparent 1px)",
            backgroundSize: "12px 12px",
          }}
        >
          {/* Skeleton layout hints so the placeholder reads as a real screen. */}
          <div aria-hidden className="absolute inset-4 grid grid-cols-4 gap-2 opacity-60">
            {variant === "desktop" && (
              <div className="row-span-3 bg-(--lp-surface-deep)" />
            )}
            <div className="col-span-3 h-6 bg-(--lp-surface-deep)" />
            <div className="col-span-2 h-14 bg-(--lp-surface)" />
            <div className="h-14 bg-(--lp-surface)" />
            <div className="col-span-3 h-20 bg-(--lp-surface)" />
          </div>
          <span className="relative border border-(--lp-line) bg-(--lp-surface) px-2.5 py-1.5 font-mono text-[10px] tracking-[0.08em] uppercase text-(--lp-muted)">
            Screenshot · {id}
          </span>
        </div>
      </div>
      <figcaption className={cn(CAPTION, "mt-3")}>
        <Bi {...caption} />
      </figcaption>
    </figure>
  );
}

// ── Product screenshot ──────────────────────────────────────────────────────
// A real capture of the app from the documentation pipeline
// (scripts/docs/ecrane → public/docs/img/<shot>.{light,dark}.webp, demo data,
// 1440×900 @2x). The theme picks the matching capture, so the screenshot
// follows the visitor's light/dark choice like the rest of the page.
export function ProductShot({
  shot,
  alt,
  caption,
  position = "left top",
  priority = false,
  className,
}: {
  shot: string;
  alt: string;
  caption?: BiText;
  position?: string;
  priority?: boolean;
  className?: string;
}) {
  const sizes = "(min-width: 1024px) 600px, 100vw";
  return (
    <figure data-pop className={cn("relative", className)}>
      <div className="relative overflow-hidden border border-(--lp-line) bg-(--lp-surface) shadow-[6px_6px_0_var(--lp-primary)]">
        <div
          aria-hidden
          className="flex h-7 items-center gap-1.5 border-b border-(--lp-hairline) bg-(--lp-panel) px-3"
        >
          <span className="h-2 w-2 rounded-full bg-(--lp-hairline)" />
          <span className="h-2 w-2 rounded-full bg-(--lp-hairline)" />
          <span className="h-2 w-2 rounded-full bg-(--lp-hairline)" />
        </div>
        <div className="relative aspect-[16/10]">
          <Image
            src={`/docs/img/${shot}.light.webp`}
            alt={alt}
            fill
            sizes={sizes}
            priority={priority}
            className="object-cover dark:hidden"
            style={{ objectPosition: position }}
          />
          <Image
            src={`/docs/img/${shot}.dark.webp`}
            alt=""
            aria-hidden
            fill
            sizes={sizes}
            className="hidden object-cover dark:block"
            style={{ objectPosition: position }}
          />
        </div>
      </div>
      {caption && (
        <figcaption className={cn(CAPTION, "mt-4 max-w-140")}>
          <Bi {...caption} />
        </figcaption>
      )}
    </figure>
  );
}

// ── Feature grid ────────────────────────────────────────────────────────────
export function FeatureGrid({
  items,
  columns = 3,
}: {
  items: {
    icon?: React.ReactNode;
    title: BiText;
    body: BiText;
    href?: string;
    linkLabel?: BiText;
  }[];
  columns?: 2 | 3 | 4;
}) {
  return (
    <div
      className={cn(
        "grid border-t border-l border-(--lp-hairline)",
        columns === 2 && "md:grid-cols-2",
        columns === 3 && "md:grid-cols-2 lg:grid-cols-3",
        columns === 4 && "md:grid-cols-2 lg:grid-cols-4",
      )}
    >
      {items.map((it, i) => (
        <div
          key={i}
          data-rv
          className="group relative flex flex-col gap-4 border-r border-b border-(--lp-hairline) bg-(--lp-surface) p-7 transition-colors duration-200 hover:bg-(--lp-panel)"
        >
          <span
            aria-hidden
            className="absolute -top-px -left-px h-3.5 w-3.5 border-t-2 border-l-2 border-(--lp-primary) opacity-0 transition-opacity duration-200 group-hover:opacity-100"
          />
          <h3 className={cn(H3, "flex items-start gap-3")}>
            {it.icon && (
              <span
                aria-hidden
                className="mt-0.5 shrink-0 text-(--lp-primary) [&_svg]:size-5"
              >
                {it.icon}
              </span>
            )}
            <span>
              <Bi {...it.title} />
            </span>
          </h3>
          <p className={cn(SMALL, "text-(--lp-soft)")}>
            <Bi {...it.body} />
          </p>
          {it.href && (
            <ArrowLink href={it.href} variant="ghost" className="mt-auto w-fit px-4 py-2">
              <Bi {...(it.linkLabel ?? { ro: "Află mai mult", en: "Learn more" })} />
            </ArrowLink>
          )}
        </div>
      ))}
    </div>
  );
}

// ── Step flow ───────────────────────────────────────────────────────────────
// Numbered steps on a drawn connector line. Optional `aside` (usually a
// screenshot) sits to the right on wide screens.
export function StepFlow({
  steps,
  aside,
}: {
  steps: { title: BiText; body: BiText }[];
  aside?: React.ReactNode;
}) {
  return (
    <div className={cn("grid gap-12", aside && "lg:grid-cols-[1fr_1fr] lg:items-center")}>
      <ol className="relative">
        <svg
          aria-hidden
          className="absolute top-4 left-4 h-[calc(100%-2rem)] w-px"
          viewBox="0 0 1 100"
          preserveAspectRatio="none"
        >
          <line x1={0.5} y1={0} x2={0.5} y2={100} stroke="var(--lp-ink)" strokeWidth={1} data-draw />
        </svg>
        {steps.map((s, i) => (
          <li key={i} data-pop className="relative flex gap-6 pb-9 last:pb-0">
            <span className="relative z-1 flex h-8 w-8 shrink-0 items-center justify-center bg-(--lp-primary) font-mono text-xs text-white">
              {String(i + 1).padStart(2, "0")}
            </span>
            <div>
              <h3 className={cn(H3, "mb-1.5")}>
                <Bi {...s.title} />
              </h3>
              <p className={cn(SMALL, "max-w-120 text-(--lp-soft)")}>
                <Bi {...s.body} />
              </p>
            </div>
          </li>
        ))}
      </ol>
      {aside}
    </div>
  );
}

// ── Stats band (light or dark) ──────────────────────────────────────────────
export function StatRow({
  items,
  dark = true,
}: {
  items: { value: string; count?: number; prefix?: string; suffix?: string; label: BiText }[];
  dark?: boolean;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-10">
      {items.map((it, i) => (
        <div
          key={i}
          data-rv
          className={cn("relative border-t pt-5", dark ? "border-[#3d3b3b]" : "border-(--lp-hairline)")}
        >
          <span
            aria-hidden
            className="absolute -top-px left-0 h-3.5 w-3.5 border-t-2 border-l-2 border-(--lp-primary)"
          />
          <div
            className={cn(
              "font-sans text-5xl font-bold tracking-[-0.02em]",
              dark ? "text-white" : "text-(--lp-ink)",
            )}
            data-count={it.count}
            data-prefix={it.prefix}
            data-suffix={it.suffix}
          >
            {it.value}
          </div>
          <p className={cn(CAPTION, "mt-3 max-w-72", dark ? "text-(--lp-on-dark)" : "text-(--lp-muted)")}>
            <Bi {...it.label} />
          </p>
        </div>
      ))}
    </div>
  );
}

// ── Quote ───────────────────────────────────────────────────────────────────
export function Quote({
  text,
  who,
  where,
}: {
  text: BiText;
  who: string;
  where: BiText;
}) {
  return (
    <blockquote
      data-rv
      className="relative border border-(--lp-hairline) bg-(--lp-surface) p-7"
    >
      <span
        aria-hidden
        className="absolute -top-px -left-px h-3.5 w-3.5 border-t-2 border-l-2 border-(--lp-primary)"
      />
      <p className={cn(BODY, "mb-5 text-(--lp-ink)")}>
        <Bi {...text} />
      </p>
      <footer className={CAPTION}>
        <span className="text-(--lp-ink)">{who}</span> · <Bi {...where} />
      </footer>
    </blockquote>
  );
}

// ── FAQ ─────────────────────────────────────────────────────────────────────
export function FAQ({ items }: { items: { q: BiText; a: BiText }[] }) {
  return (
    <div className="divide-y divide-(--lp-hairline) border-y border-(--lp-hairline)">
      {items.map((it, i) => (
        <details key={i} data-rv className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 font-sans text-lg font-semibold text-(--lp-ink) [&::-webkit-details-marker]:hidden">
            <span>
              <Bi {...it.q} />
            </span>
            <span
              aria-hidden
              className="relative h-4 w-4 shrink-0 before:absolute before:top-1/2 before:left-0 before:h-px before:w-full before:bg-(--lp-ink) after:absolute after:top-0 after:left-1/2 after:h-full after:w-px after:bg-(--lp-ink) after:transition-transform after:duration-200 group-open:after:rotate-90"
            />
          </summary>
          <p className={cn(BODY, "max-w-180 pb-6 text-(--lp-soft)")}>
            <Bi {...it.a} />
          </p>
        </details>
      ))}
    </div>
  );
}

// ── Closing band ────────────────────────────────────────────────────────────
export function CTABand({
  title,
  lead,
  primary = { href: "/contact#demo", label: { ro: "Solicitați acces la demo", en: "Get demo access" } },
  secondary = { href: "/sign-up", label: { ro: "Creați contul cabinetului", en: "Create your practice account" } },
}: {
  title: BiText;
  lead: BiText;
  primary?: { href: string; label: BiText };
  secondary?: { href: string; label: BiText } | null;
}) {
  return (
    <section data-reveal className="bg-[#141414] px-8 py-24 text-center">
      <div className="mx-auto flex max-w-200 flex-col items-center">
        <h2 data-split className={cn(H2, "mb-5 text-white")}>
          <Bi {...title} />
        </h2>
        <p data-rv className={cn(BODY, "mb-9 max-w-150 text-(--lp-on-dark)")}>
          <Bi {...lead} />
        </p>
        <div data-rv className="flex flex-wrap justify-center gap-3">
          <ArrowLink href={primary.href} className="h-13 px-6">
            <Bi {...primary.label} />
          </ArrowLink>
          {secondary && (
            <ArrowLink href={secondary.href} variant="light" className="h-13 px-6">
              <Bi {...secondary.label} />
            </ArrowLink>
          )}
        </div>
      </div>
    </section>
  );
}

// ── Comparison table ────────────────────────────────────────────────────────
export type Cell = boolean | BiText;

export function ComparisonTable({
  tiers,
  groups,
}: {
  tiers: string[];
  groups: { title: BiText; rows: { label: BiText; cells: Cell[] }[] }[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-160 border-collapse font-mono text-sm">
        <thead>
          <tr className="border-b border-(--lp-line)">
            <th className="py-4 text-left font-normal text-(--lp-muted)" />
            {tiers.map((t) => (
              <th key={t} className="py-4 text-center font-sans text-base font-semibold text-(--lp-ink)">
                {t}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((g, gi) => (
          <tbody key={gi}>
            <tr>
              <th
                colSpan={tiers.length + 1}
                className={cn(LABEL, "pt-8 pb-3 text-left text-(--lp-primary)")}
              >
                <Bi {...g.title} />
              </th>
            </tr>
            {g.rows.map((r, ri) => (
              <tr key={ri} data-rv className="border-b border-(--lp-hairline)">
                <th scope="row" className="py-3 pr-4 text-left font-normal text-(--lp-soft)">
                  <Bi {...r.label} />
                </th>
                {r.cells.map((c, ci) => (
                  <td key={ci} className="py-3 text-center text-(--lp-ink)">
                    {c === true ? (
                      <Check aria-label="da" className="mx-auto size-4 text-(--lp-primary)" />
                    ) : c === false ? (
                      <Minus aria-label="nu" className="mx-auto size-4 text-(--lp-faint)" />
                    ) : (
                      <Bi {...c} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
