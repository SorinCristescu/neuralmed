"use client";

import * as React from "react";
import { ViewTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { cn } from "@/lib/utils";

// One portal screen (#142, DESIGN.md § 14). On the phone: a navigation bar,
// transparent over a large title that collapses into it on scroll, with
// „‹ Înapoi” and a swipe from the left edge for pushed screens. On desktop:
// the cabinet app's 56px top bar with the trail, and the page header.
//
// Forward links carry transitionTypes={["nav-forward"]}, back links
// ["nav-back"]: the content slides in that direction (portal.css). The
// device's back button carries no type, so only the folder morph plays.

const SLIDE = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "none" } as const;

export function PortalScreen({
  title,
  subtitle,
  section,
  back,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  /** The tab this screen belongs to, for the desktop trail. */
  section: { label: string; href: string };
  /** Where back leads (pushed screens only). */
  back?: { label: string; href: string };
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const heading = React.useRef<HTMLHeadingElement>(null);
  const [collapsed, setCollapsed] = React.useState(false);

  React.useEffect(() => {
    const el = heading.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setCollapsed(!e.isIntersecting), { rootMargin: "-44px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Swipe from the left edge to go back, as on iOS (useful in the installed app).
  const swipe = React.useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    swipe.current = back && e.touches[0].clientX < 20 ? e.touches[0].clientX : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (swipe.current !== null && e.changedTouches[0].clientX - swipe.current > 80) router.back();
    swipe.current = null;
  };

  return (
    <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {/* Phone and tablet: the navigation bar. */}
      <div
        className={cn(
          "sticky top-0 z-20 flex h-11 items-center px-1 pt-[env(safe-area-inset-top)] transition-[background-color,border-color] duration-200 lg:hidden",
          collapsed ? "border-b border-border-muted bg-[var(--p-bar)] backdrop-blur-xl" : "border-b border-transparent",
        )}
      >
        {back && (
          <Link href={back.href} transitionTypes={["nav-back"]} className="flex min-h-11 min-w-0 items-center gap-0.5 pr-2 font-mono text-[15px] text-primary">
            <ChevronLeft aria-hidden className="size-6 shrink-0" strokeWidth={2.2} />
            <span className="max-w-32 truncate">{back.label}</span>
          </Link>
        )}
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute left-1/2 max-w-[50%] -translate-x-1/2 truncate font-sans text-[15px] font-semibold transition-opacity duration-200",
            collapsed ? "opacity-100" : "opacity-0",
          )}
        >
          {title}
        </span>
      </div>

      {/* Desktop: the cabinet app's top bar, with the trail. */}
      <div className="sticky top-0 z-20 hidden h-14 items-center gap-2 border-b border-border-muted bg-background px-4 font-mono text-xs uppercase tracking-[0.04em] lg:flex">
        <span className="text-muted-foreground">Portal</span>
        <span className="text-muted-foreground">/</span>
        {back || section.href !== "/portal" ? (
          <Link href={section.href} transitionTypes={["nav-back"]} className="hover:text-primary">
            {section.label}
          </Link>
        ) : (
          <span className="text-muted-foreground">{section.label}</span>
        )}
        {back && back.href !== section.href && (
          <>
            <span className="text-muted-foreground">/</span>
            <Link href={back.href} transitionTypes={["nav-back"]} className="hover:text-primary">
              {back.label}
            </Link>
          </>
        )}
        {(back || section.label !== title) && (
          <>
            <span className="text-muted-foreground">/</span>
            <span className="truncate text-muted-foreground">{title}</span>
          </>
        )}
      </div>

      <ViewTransition enter={SLIDE} exit={SLIDE} default="none">
        <div className="mx-auto grid w-full max-w-2xl gap-5 px-4 pb-12 pt-1 md:px-6 lg:max-w-5xl lg:gap-6 lg:p-8">
          <header className="flex items-end justify-between gap-3">
            <div className={cn("grid min-w-0 gap-1 transition-opacity duration-200", collapsed && "max-lg:opacity-0")}>
              <h1 ref={heading} className="text-balance font-sans text-[32px] font-bold leading-[1.1] tracking-tight lg:text-2xl">
                {title}
              </h1>
              {subtitle && <p className="font-mono text-xs text-muted-foreground">{subtitle}</p>}
            </div>
            {action}
          </header>
          {children}
        </div>
      </ViewTransition>
    </div>
  );
}
