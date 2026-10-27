"use client";

// PROTOTYPE (#81), throwaway: the two shells and the pieces every screen uses.
// Desktop (≥ 1024px wide) is the cabinet app's frame: a 12.5rem sidebar, a
// 56px top bar with breadcrumb, square everything. Phone and tablet are a
// native app: a large title that collapses into the navigation bar, screens
// pushed from the right, a translucent tab bar, sheets with a grabber.
// Corners and ground come from portal.css (--r-*, --p-ground).

import * as React from "react";
import { flushSync } from "react-dom";
import { Bell, ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";

import { BrandLock } from "@/components/brand/brand-lock";
import { cn } from "@/lib/utils";

import { ACCOUNT, PERSONS, type FamilyColor, type Person } from "./data";
import { useStore, useTodo, type Screen } from "./store";

export type Shape = "phone" | "tablet" | "desktop";
const ShapeCtx = React.createContext<Shape>("phone");
export const useShape = () => React.useContext(ShapeCtx);

export const fam = (c: FamilyColor) => `var(--fam-${c})`;
export const famSoft = (c: FamilyColor) => `var(--fam-${c}-soft)`;
/** The person's colour as text on the page (lighter in the dark theme). */
export const famInk = (c: FamilyColor) => `var(--fam-${c}-ink)`;

/** Runs a navigation inside a view transition when the browser has them; the
 *  shell skips its own push motion for that one change. */
let viewTransitionRunning = false;
export function withViewTransition(go: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return go();
  viewTransitionRunning = true;
  doc.startViewTransition(go).finished.finally(() => {
    viewTransitionRunning = false;
  });
}

export type TabDef = { id: string; label: string; icon: LucideIcon; root: Screen; badge?: (t: ReturnType<typeof useTodo>) => number };

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = React.useRef<T>(null);
  const [w, setW] = React.useState(0);
  React.useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    setW(ref.current.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// ── The app ──────────────────────────────────────────────────────────────────

export function App({
  tabs,
  render,
  titleOf,
  overlay,
}: {
  tabs: TabDef[];
  render: (s: Screen) => React.ReactNode;
  titleOf: (s: Screen) => string;
  /** Full-screen flows (sign-in, welcome), drawn above the shell. */
  overlay?: React.ReactNode;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const shape: Shape = width >= 1024 ? "desktop" : width >= 700 ? "tablet" : "phone";
  return (
    <ShapeCtx.Provider value={shape}>
      <div ref={ref} data-shape={shape} className="nmp relative h-full w-full overflow-hidden bg-[var(--p-ground)] text-foreground">
        {width > 0 &&
          (shape === "desktop" ? (
            <DesktopShell tabs={tabs} render={render} titleOf={titleOf} />
          ) : (
            <MobileShell tabs={tabs} render={render} titleOf={titleOf} />
          ))}
        {overlay}
        <SheetHost />
        <Toast />
      </div>
    </ShapeCtx.Provider>
  );
}

/** Whether the large title has scrolled under the navigation bar. */
const CollapsedCtx = React.createContext(false);

function MobileShell({ tabs, render, titleOf }: { tabs: TabDef[]; render: (s: Screen) => React.ReactNode; titleOf: (s: Screen) => string }) {
  const s = useStore();
  const todo = useTodo();
  const shape = useShape();
  const stack = s.stacks[s.tab] ?? [];
  const prev = stack[stack.length - 2];
  const scroller = React.useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = React.useState(false);

  // Back pops one screen, from the button, the device's back or an edge
  // swipe; leaving a person folds their screen into the folder again.
  const screenId = s.screen.id;
  const dispatch = s.dispatch;
  const popOne = React.useCallback(() => {
    const back = () => flushSync(() => dispatch({ type: "back" }));
    if (screenId === "person") withViewTransition(back);
    else back();
  }, [screenId, dispatch]);
  // Each pushed screen is a history entry, so the device's (and the
  // installed app's) back pops it instead of leaving the portal.
  const depthSeen = React.useRef(s.depth);
  React.useEffect(() => {
    if (s.depth > depthSeen.current) window.history.pushState({ ...window.history.state, nmpDepth: s.depth }, "");
    depthSeen.current = s.depth;
  }, [s.depth]);
  React.useEffect(() => {
    const onPop = () => {
      if (depthSeen.current > 1) {
        depthSeen.current -= 1;
        popOne();
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [popOne]);
  const goBack = () => (window.history.state?.nmpDepth ? window.history.back() : popOne());

  // Swipe from the left edge to go back, as on iOS.
  const [swipe, setSwipe] = React.useState<{ x0: number; dx: number } | null>(null);

  // Push from the right when the stack grows, pop when it shrinks, a quiet
  // fade when the tab changes: the direction of travel is the meaning.
  // Derived during render from the previous position (React's pattern for
  // state that follows props), so the class lands on the new screen at once.
  const [nav, setNav] = React.useState({ tab: s.tab, depth: s.depth, motion: "" });
  if (nav.tab !== s.tab || nav.depth !== s.depth) {
    const motion = viewTransitionRunning ? "" : nav.tab !== s.tab ? "nmp-fade" : s.depth > nav.depth ? "nmp-push" : "nmp-pop";
    setNav({ tab: s.tab, depth: s.depth, motion });
    setCollapsed(false);
  }
  const motion = nav.motion;
  React.useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [s.tab, s.depth, s.screen]);

  return (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          "relative z-10 flex h-11 shrink-0 items-center px-1 pt-[env(safe-area-inset-top)] transition-[background-color,border-color] duration-200",
          // Transparent over the large title, a frosted bar once it scrolls under.
          collapsed ? "border-b border-border-muted bg-[var(--p-bar)] backdrop-blur-xl" : "border-b border-transparent bg-transparent",
        )}
      >
        {s.depth > 1 && (
          <button
            type="button"
            onClick={goBack}
            className="flex min-h-11 min-w-0 items-center gap-0.5 pr-2 font-mono text-[15px] text-primary"
          >
            <ChevronLeft className="size-6 shrink-0" strokeWidth={2.2} />
            <span className="max-w-28 truncate">{prev ? titleOf(prev) : "Înapoi"}</span>
          </button>
        )}
        <span
          aria-hidden={!collapsed}
          className={cn(
            "pointer-events-none absolute left-1/2 max-w-[50%] -translate-x-1/2 truncate font-sans text-[15px] font-semibold transition-opacity duration-200",
            collapsed ? "opacity-100" : "opacity-0",
          )}
        >
          {titleOf(s.screen)}
        </span>
      </div>
      <div
        ref={scroller}
        onScroll={(e) => setCollapsed(e.currentTarget.scrollTop > 44)}
        onPointerDown={(e) => {
          const left = e.currentTarget.getBoundingClientRect().left;
          if (s.depth > 1 && e.clientX - left < 24) setSwipe({ x0: e.clientX, dx: 0 });
        }}
        onPointerMove={(e) => swipe && setSwipe({ ...swipe, dx: Math.max(0, e.clientX - swipe.x0) })}
        onPointerUp={() => {
          if (swipe && swipe.dx > 90) goBack();
          setSwipe(null);
        }}
        onPointerCancel={() => setSwipe(null)}
        style={swipe?.dx ? { transform: `translateX(${swipe.dx}px)` } : undefined}
        className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
      >
        <CollapsedCtx.Provider value={collapsed}>
          <div key={`${s.tab}:${s.depth}`} className={cn("mx-auto w-full px-4 pb-12 pt-1", shape === "tablet" && "max-w-2xl px-6", motion)}>
            {render(s.screen)}
          </div>
        </CollapsedCtx.Provider>
      </div>
      <nav
        aria-label="Navigare"
        className="relative z-10 grid shrink-0 border-t border-border-muted bg-[var(--p-bar)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      >
        {tabs.map((t) => {
          const active = s.tab === t.id;
          const n = t.badge?.(todo) ?? 0;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => s.dispatch({ type: "tab", tab: t.id })}
              aria-current={active ? "page" : undefined}
              aria-label={n ? `${t.label}, ${n} de făcut` : t.label}
              className={cn("flex min-h-[52px] flex-col items-center justify-center gap-0.5 pt-1.5 pb-1", active ? "text-primary" : "text-muted-foreground")}
            >
              <span className="relative">
                <t.icon className="size-[26px]" strokeWidth={active ? 2.1 : 1.6} />
                {n > 0 && (
                  <span className="nmp-num absolute -right-2.5 -top-1 min-w-[18px] rounded-full bg-destructive px-1 text-center font-mono text-[10px] font-medium leading-[18px] text-white ring-2 ring-[var(--p-ground)]">
                    {n}
                  </span>
                )}
              </span>
              <span className="font-mono text-[10px] tracking-[0.01em]">{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

function DesktopShell({ tabs, render, titleOf }: { tabs: TabDef[]; render: (s: Screen) => React.ReactNode; titleOf: (s: Screen) => string }) {
  const s = useStore();
  const todo = useTodo();
  const stack = s.stacks[s.tab] ?? [];
  const tab = tabs.find((t) => t.id === s.tab)!;
  const waiting = todo.unread + todo.newDocs.length + todo.newNotes.length;
  return (
    <div className="flex h-full bg-background">
      <aside className="flex w-[12.5rem] shrink-0 flex-col border-r border-border-muted bg-sidebar">
        <div className="flex h-14 items-center border-b border-border-muted pl-4">
          <BrandLock href="#" />
        </div>
        <nav className="grid gap-2 px-2 pt-8" aria-label="Navigare">
          {tabs.map((t) => {
            const active = s.tab === t.id;
            const n = t.badge?.(todo) ?? 0;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => s.dispatch({ type: "tab", tab: t.id })}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-8 items-center gap-2 px-2 font-mono text-xs font-medium uppercase tracking-[0.04em] transition-colors duration-150",
                  active ? "bg-primary text-white" : "text-foreground hover:bg-primary hover:text-white",
                )}
              >
                <t.icon className="size-4.5" />
                <span className="flex-1 text-left">{t.label}</span>
                {n > 0 && <span className="nmp-num min-w-5 rounded-full bg-destructive px-1 text-center text-[10px] leading-5 text-white">{n}</span>}
              </button>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-border-muted p-2">
          <button
            type="button"
            onClick={() => s.dispatch({ type: "push", screen: { id: "profile" } })}
            className="flex w-full items-center gap-2 p-2 text-left transition-colors duration-150 hover:bg-surface-deep"
          >
            <Avatar person={PERSONS[0]} size="sm" />
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium">{ACCOUNT.name}</span>
              <span className="block truncate font-mono text-[10px] text-muted-foreground">{ACCOUNT.email}</span>
            </span>
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border-muted bg-background px-4">
          <ol className="flex min-w-0 items-center gap-2 font-mono text-xs uppercase tracking-[0.04em]">
            <li className="text-muted-foreground">Portal</li>
            {stack.map((sc, i) => (
              <React.Fragment key={i}>
                <li className="text-muted-foreground">/</li>
                <li className="truncate">
                  {i === stack.length - 1 ? (
                    <span className="text-muted-foreground">{i === 0 ? tab.label : titleOf(sc)}</span>
                  ) : (
                    <button
                      type="button"
                      className="uppercase hover:text-primary"
                      onClick={() => {
                        for (let k = stack.length - 1; k > i; k--) s.dispatch({ type: "back" });
                      }}
                    >
                      {i === 0 ? tab.label : titleOf(sc)}
                    </button>
                  )}
                </li>
              </React.Fragment>
            ))}
          </ol>
          <span className="relative" title="Noutăți: mesaje necitite, documente și note de la medic" aria-label={waiting ? `${waiting} noutăți: mesaje, documente și note` : "Nicio noutate"}>
            <Bell className="size-5" />
            {waiting > 0 && (
              <span className="nmp-num absolute -right-2 -top-1.5 min-w-4 rounded-full bg-destructive px-1 text-center font-mono text-[10px] leading-4 text-white">{waiting}</span>
            )}
          </span>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-5xl gap-6 p-8">
            {s.depth > 1 && (
              <button
                type="button"
                onClick={() => s.dispatch({ type: "back" })}
                className="flex w-fit items-center gap-1 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground hover:text-primary"
              >
                <ChevronLeft className="size-4" /> Înapoi
              </button>
            )}
            {render(s.screen)}
          </div>
        </main>
      </div>
    </div>
  );
}

// ── Sheets and toasts ───────────────────────────────────────────────────────

type SheetValue = NonNullable<ReturnType<typeof useStore>["sheet"]>;
let sheetRenderer: ((sheet: SheetValue) => React.ReactNode) | null = null;
export function registerSheets(fn: (sheet: SheetValue) => React.ReactNode) {
  sheetRenderer = fn;
}

function SheetHost() {
  const s = useStore();
  const shape = useShape();
  const [drag, setDrag] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const start = React.useRef(0);
  const panel = React.useRef<HTMLDivElement>(null);
  const open = !!s.sheet;
  const dispatch = s.dispatch;
  // Focus moves into the sheet, stays there, and Escape closes it.
  React.useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const first = panel.current?.querySelector<HTMLElement>("button, [href], input, textarea, select");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dispatch({ type: "sheet", sheet: null });
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>("button, [href], input, textarea, select")];
      if (!items.length) return;
      const [a, z] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus();
    };
  }, [open, dispatch]);
  if (!s.sheet || !sheetRenderer) return null;
  const close = () => {
    setDrag(0);
    s.dispatch({ type: "sheet", sheet: null });
  };
  const desktop = shape === "desktop";
  return (
    <div className={cn("nmp-scrim absolute inset-0 z-40 flex justify-center bg-ink/40", desktop ? "items-center" : "items-end")} onClick={close}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{ transform: drag ? `translateY(${drag}px)` : undefined, transition: dragging ? undefined : "transform 240ms var(--ease-out)" }}
        className={cn(
          "nmp-sheet max-h-[88%] w-full overflow-y-auto bg-card",
          desktop ? "max-w-md border border-border p-6 shadow-lg" : "rounded-t-[var(--r-sheet)] px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-2 shadow-[0_-8px_32px_rgba(0,0,0,0.12)]",
          shape === "tablet" && "max-w-xl",
        )}
      >
        {!desktop && (
          // Drag the grabber down to dismiss, as on iOS.
          <div
            className="-mx-5 mb-2 flex cursor-grab touch-none justify-center pb-2 pt-1"
            onPointerDown={(e) => {
              start.current = e.clientY;
              setDragging(true);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => dragging && setDrag(Math.max(0, e.clientY - start.current))}
            onPointerUp={() => {
              setDragging(false);
              if (drag > 90) close();
              else setDrag(0);
            }}
          >
            <span className="h-[5px] w-10 rounded-full bg-border-muted" />
          </div>
        )}
        {sheetRenderer(s.sheet)}
      </div>
    </div>
  );
}

function Toast() {
  const s = useStore();
  const shape = useShape();
  if (!s.toast) return null;
  return (
    <div role="status" className={cn("pointer-events-none absolute inset-x-0 z-50 flex justify-center px-4", shape === "desktop" ? "bottom-8" : "bottom-[76px]")}>
      <div className={cn("nmp-sheet bg-ink px-4 py-3 font-mono text-xs text-white shadow-lg", shape !== "desktop" && "rounded-full")}>{s.toast}</div>
    </div>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────────

export function Avatar({ person, name, size = "md" }: { person?: Person; name?: string; size?: "sm" | "md" | "lg" | "xl" }) {
  const label = person?.name ?? name ?? "";
  const initials = label
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("");
  return (
    <span
      aria-hidden
      style={{ background: person ? fam(person.color) : undefined }}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-mono font-medium text-white",
        !person && "bg-ink",
        size === "sm" && "size-7 text-[10px]",
        size === "md" && "size-9 text-[11px]",
        size === "lg" && "size-12 text-sm",
        size === "xl" && "size-16 text-lg",
      )}
    >
      {initials}
    </span>
  );
}

/** A screen's title: a large title on the phone (it collapses into the bar
 *  on scroll), the cabinet page header on desktop. What qualifies the title
 *  goes under it, never above. */
export function Page({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode }) {
  const shape = useShape();
  const collapsed = React.useContext(CollapsedCtx);
  return (
    <div className={cn("grid", shape === "desktop" ? "gap-6" : "gap-5")}>
      <header className={cn("flex items-end justify-between gap-3", shape !== "desktop" && "pt-1")}>
        <div className={cn("grid min-w-0 gap-1 transition-opacity duration-200", collapsed && "opacity-0")}>
          <h1 className={cn("text-balance font-sans font-bold tracking-tight", shape === "desktop" ? "text-2xl" : "text-[32px] leading-[1.1]")}>{title}</h1>
          {subtitle && <p className="font-mono text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </div>
  );
}

export function Section({ title, action, children }: { title?: string; action?: React.ReactNode; children: React.ReactNode }) {
  const shape = useShape();
  return (
    <section className="grid gap-2">
      {(title || action) && (
        <div className={cn("flex items-center justify-between", shape !== "desktop" && "px-1")}>
          {title && <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** A grouped list: an inset list on the phone, the ruled list on desktop. */
export function List({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-px overflow-hidden rounded-[var(--r-card)] border border-border-muted bg-border-muted">{children}</div>;
}

export function Row({
  title,
  subtitle,
  meta,
  leading,
  onClick,
  tone,
  chevron = true,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  meta?: React.ReactNode;
  leading?: React.ReactNode;
  onClick?: () => void;
  tone?: "danger" | "primary";
  chevron?: boolean;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "flex min-h-[52px] w-full items-center gap-3 bg-card px-4 py-3 text-left transition-colors duration-150",
        onClick && "hover:bg-[var(--p-press)] active:bg-[var(--p-press)]",
      )}
    >
      {leading}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className={cn("text-sm font-medium", tone === "danger" && "text-danger-strong", tone === "primary" && "text-primary")}>{title}</span>
        {subtitle && <span className="text-xs leading-snug text-muted-foreground">{subtitle}</span>}
      </span>
      {meta && <span className="nmp-num shrink-0 text-right font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">{meta}</span>}
      {onClick && chevron && <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />}
    </Tag>
  );
}

export function Badge({ tone, children }: { tone: "warning" | "danger" | "success" | "primary" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--r-badge)] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.04em]",
        tone === "warning" && "border-warning/40 bg-warning/10 text-warning",
        tone === "danger" && "border-destructive/40 bg-destructive/10 text-danger-strong",
        tone === "success" && "border-success/40 bg-success/10 text-success",
        tone === "primary" && "border-primary/40 bg-primary/10 text-primary",
        tone === "muted" && "border-border-muted bg-surface-card text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  /** "sm": a second-level filter, small pills, so it never competes with the screen's own parts. */
  size?: "md" | "sm";
}) {
  const desktop = useShape() === "desktop";
  if (size === "sm" && !desktop) {
    return (
      <div role="tablist" className="flex gap-1.5">
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onChange(o.value)}
              className={cn(
                "min-h-8 rounded-[var(--r-chip)] px-3 font-mono text-xs transition-colors duration-150",
                on ? "bg-ink text-white dark:bg-white dark:text-ink" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div
      role="tablist"
      className={cn("grid p-0.5", desktop ? "border border-border bg-surface-card" : "rounded-[var(--r-seg)] bg-surface-deep/70")}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "min-h-9 truncate px-2 py-1.5 font-mono text-xs uppercase tracking-[0.04em] transition-colors duration-150",
              desktop ? (on ? "bg-ink text-white" : "text-foreground") : on ? "rounded-[calc(var(--r-seg)-2px)] bg-card text-foreground shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-muted-foreground",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A screen's top-level parts: a segmented control on the phone, the
 *  cabinet app's underline tabs on desktop. */
export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const desktop = useShape() === "desktop";
  if (!desktop) return <Segmented value={value} options={options} onChange={onChange} />;
  return (
    <div role="tablist" className="flex gap-6 border-b border-border-muted">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "-mb-px border-b-2 py-3 font-mono text-xs font-medium uppercase tracking-[0.04em] transition-colors duration-150",
              on ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Whose things the list shows: everyone, or one person, each in their colour. */
export function PersonChips() {
  const s = useStore();
  const opts = [{ id: "all" as const, label: "Toți", color: null }, ...PERSONS.map((p) => ({ id: p.id, label: p.short, color: p.color }))];
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
      {opts.map((o) => {
        const on = s.person === o.id;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => s.dispatch({ type: "person", person: o.id })}
            style={on && o.color ? { background: fam(o.color), borderColor: fam(o.color) } : undefined}
            className={cn(
              "flex min-h-9 shrink-0 items-center gap-1.5 rounded-[var(--r-chip)] border px-3.5 font-mono text-xs transition-colors duration-150",
              on ? "border-ink bg-ink text-white" : "border-border-muted bg-card text-foreground",
            )}
          >
            {o.color && !on && <span className="size-2 rounded-full" style={{ background: fam(o.color) }} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[var(--r-card)] border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">{children}</p>;
}

export function Card({ children, className, onClick, style }: { children: React.ReactNode; className?: string; onClick?: () => void; style?: React.CSSProperties }) {
  const desktop = useShape() === "desktop";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      style={style}
      className={cn(
        "grid gap-3 rounded-[var(--r-card)] border bg-card p-4 text-left transition-colors duration-150",
        desktop ? "border-border" : "border-border-muted",
        onClick && (desktop ? "hover:border-primary" : "active:bg-[var(--p-press)]"),
        className,
      )}
    >
      {children}
    </Tag>
  );
}
