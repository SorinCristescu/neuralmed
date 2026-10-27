"use client";

// PROTOTYPE (#81), throwaway: the two shells and the small pieces every
// screen uses. Desktop (container ≥ 1024px) is the cabinet app's frame: a
// 12.5rem sidebar, a 56px top bar with breadcrumb, a max-w page. Phone and
// tablet are an app: a navigation bar with back, large titles, a bottom tab
// bar, bottom sheets. Never a hamburger.

import * as React from "react";
import { Bell, ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";

import { BrandLock } from "@/components/brand/brand-lock";
import { cn } from "@/lib/utils";

import { ACCOUNT, PERSONS } from "./data";
import { useStore, useTodo, type Screen } from "./store";

export type Shape = "phone" | "tablet" | "desktop";
const ShapeCtx = React.createContext<Shape>("phone");
export const useShape = () => React.useContext(ShapeCtx);

export type TabDef = { id: string; label: string; icon: LucideIcon; root: Screen; badge?: (t: ReturnType<typeof useTodo>) => number };

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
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
      <div ref={ref} className="relative h-full w-full overflow-hidden bg-background text-foreground">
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

function MobileShell({ tabs, render, titleOf }: { tabs: TabDef[]; render: (s: Screen) => React.ReactNode; titleOf: (s: Screen) => string }) {
  const s = useStore();
  const todo = useTodo();
  const shape = useShape();
  const stack = s.stacks[s.tab] ?? [];
  const prev = stack[stack.length - 2];
  const scroller = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [s.screen, s.tab]);
  return (
    <div className="flex h-full flex-col">
      {/* The navigation bar: back to the previous screen, the title once the
          page is pushed. Root screens carry their own large title. */}
      <div className="flex h-12 shrink-0 items-center border-b border-border-muted bg-background/95 px-2 pt-[env(safe-area-inset-top)] backdrop-blur">
        {s.depth > 1 ? (
          <>
            <button
              type="button"
              onClick={() => s.dispatch({ type: "back" })}
              className="flex min-w-0 items-center gap-0.5 py-2 pr-2 font-mono text-sm text-primary"
            >
              <ChevronLeft className="size-5 shrink-0" />
              <span className="max-w-28 truncate">{prev ? titleOf(prev) : "Înapoi"}</span>
            </button>
            <span className="absolute left-1/2 max-w-[45%] -translate-x-1/2 truncate font-sans text-[15px] font-semibold">
              {titleOf(s.screen)}
            </span>
          </>
        ) : (
          <span className="px-2 font-mono text-[11px] uppercase tracking-[0.04em] text-faint">NeuralMed</span>
        )}
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className={cn("mx-auto w-full px-4 pb-10 pt-4", shape === "tablet" && "max-w-2xl px-6")}>{render(s.screen)}</div>
      </div>
      {/* The tab bar: always there, one tap to each part of the app. */}
      <nav
        aria-label="Navigare"
        className="grid shrink-0 border-t border-border-muted bg-background pb-[env(safe-area-inset-bottom)]"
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
              className={cn("relative flex flex-col items-center gap-1 pb-1.5 pt-2", active ? "text-primary" : "text-muted-foreground")}
            >
              <span className="relative">
                <t.icon className="size-6" strokeWidth={active ? 2.2 : 1.6} />
                {n > 0 && (
                  <span className="absolute -right-2.5 -top-1 min-w-4 rounded-full bg-destructive px-1 text-center font-mono text-[10px] leading-4 text-white">
                    {n}
                  </span>
                )}
              </span>
              <span className="font-mono text-[10px] tracking-[0.02em]">{t.label}</span>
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
  const person = s.person === "all" ? "Toată familia" : PERSONS.find((p) => p.id === s.person)!.short;
  return (
    <div className="flex h-full">
      <aside className="flex w-[12.5rem] shrink-0 flex-col border-r border-border-muted bg-sidebar">
        <div className="flex h-14 items-center border-b border-border-muted pl-4">
          <BrandLock href="#" />
        </div>
        <nav className="grid gap-2 px-2 pt-8">
          {tabs.map((t) => {
            const active = s.tab === t.id;
            const n = t.badge?.(todo) ?? 0;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => s.dispatch({ type: "tab", tab: t.id })}
                className={cn(
                  "flex h-8 items-center gap-2 px-2 font-mono text-xs font-medium uppercase tracking-[0.04em]",
                  active ? "bg-primary text-white" : "text-foreground hover:bg-primary hover:text-white",
                )}
              >
                <t.icon className="size-4.5" />
                <span className="flex-1 text-left">{t.label}</span>
                {n > 0 && <span className="min-w-5 rounded-full bg-destructive px-1 text-center text-[10px] leading-5 text-white">{n}</span>}
              </button>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-border-muted p-2">
          <button
            type="button"
            onClick={() => s.dispatch({ type: "push", screen: { id: "profile" } })}
            className="flex w-full items-center gap-2 p-2 text-left hover:bg-surface-deep"
          >
            <Avatar name={ACCOUNT.name} />
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium">{ACCOUNT.name}</span>
              <span className="block truncate font-mono text-[10px] text-faint">{ACCOUNT.email}</span>
            </span>
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border-muted bg-background px-4">
          <ol className="flex min-w-0 items-center gap-2 font-mono text-xs uppercase tracking-[0.04em]">
            <li>
              <button type="button" onClick={() => s.dispatch({ type: "sheet", sheet: { id: "person" } })} className="hover:text-primary">
                {person} ▾
              </button>
            </li>
            {stack.map((sc, i) => (
              <React.Fragment key={i}>
                <li className="text-faint">/</li>
                <li className="truncate">
                  {i === stack.length - 1 ? (
                    <span className="text-muted-foreground">{i === 0 ? tab.label : titleOf(sc)}</span>
                  ) : (
                    <button
                      type="button"
                      className="hover:text-primary"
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
          <span className="relative">
            <Bell className="size-5" />
            {todo.unread + todo.newDocs.length + todo.newNotes.length > 0 && (
              <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-destructive px-1 text-center font-mono text-[10px] leading-4 text-white">
                {todo.unread + todo.newDocs.length + todo.newNotes.length}
              </span>
            )}
          </span>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-5xl gap-6 p-8">
            {s.depth > 1 && (
              <button type="button" onClick={() => s.dispatch({ type: "back" })} className="flex w-fit items-center gap-1 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground hover:text-primary">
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

let sheetRenderer: ((id: NonNullable<ReturnType<typeof useStore>["sheet"]>) => React.ReactNode) | null = null;
export function registerSheets(fn: typeof sheetRenderer) {
  sheetRenderer = fn;
}

function SheetHost() {
  const s = useStore();
  const shape = useShape();
  if (!s.sheet || !sheetRenderer) return null;
  const close = () => s.dispatch({ type: "sheet", sheet: null });
  return (
    <div className="absolute inset-0 z-40 flex items-end justify-center bg-ink/40 data-[desktop=true]:items-center" data-desktop={shape === "desktop"} onClick={close}>
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "max-h-[85%] w-full overflow-y-auto border-border bg-card",
          shape === "desktop" ? "max-w-md border p-6 shadow-lg" : "border-t px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-2",
          shape === "tablet" && "max-w-xl border-x",
        )}
      >
        {shape !== "desktop" && <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border-muted" />}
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
    <div className={cn("pointer-events-none absolute inset-x-0 z-50 flex justify-center px-4", shape === "desktop" ? "bottom-8" : "bottom-24")}>
      <div className="border border-ink bg-ink px-4 py-3 font-mono text-xs text-white">{s.toast}</div>
    </div>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────────

export function Avatar({ name, tone = "ink" }: { name: string; tone?: "ink" | "primary" | "success" }) {
  const initials = name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("");
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-medium text-white",
        tone === "ink" && "bg-ink",
        tone === "primary" && "bg-primary",
        tone === "success" && "bg-success",
      )}
    >
      {initials}
    </span>
  );
}

/** A screen's title: a large title on the phone, the cabinet page header on desktop. */
export function Page({
  title,
  eyebrow,
  action,
  children,
}: {
  title: string;
  eyebrow?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const shape = useShape();
  return (
    <div className="grid gap-6">
      <header className="flex items-end justify-between gap-3">
        <div className="grid gap-1">
          {eyebrow && <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{eyebrow}</p>}
          <h1 className={cn("font-sans font-bold tracking-tight", shape === "desktop" ? "text-2xl" : "text-[28px] leading-tight")}>{title}</h1>
        </div>
        {action}
      </header>
      {children}
    </div>
  );
}

export function Section({ title, action, children }: { title?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      {(title || action) && (
        <div className="flex items-center justify-between">
          {title && <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** A grouped list, like iOS inset lists but square and ink-bordered. */
export function List({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-px border border-border-muted bg-border-muted">{children}</div>;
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
  tone?: "warning" | "danger" | "success" | "primary";
  chevron?: boolean;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn("flex min-h-14 w-full items-center gap-3 bg-card px-4 py-3 text-left", onClick && "active:bg-surface-card hover:bg-surface-card")}
    >
      {leading}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className={cn("text-sm font-medium", tone === "danger" && "text-danger-strong", tone === "primary" && "text-primary")}>{title}</span>
        {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
      </span>
      {meta && <span className="shrink-0 text-right font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">{meta}</span>}
      {onClick && chevron && <ChevronRight className="size-4 shrink-0 text-faint" />}
    </Tag>
  );
}

export function Badge({ tone, children }: { tone: "warning" | "danger" | "success" | "primary" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.04em]",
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

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="grid border border-border bg-surface-card p-0.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn("truncate px-2 py-1.5 font-mono text-xs uppercase tracking-[0.04em]", value === o.value ? "bg-ink text-white" : "text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Whose things the list shows: everyone, me, or one person in my care. */
export function PersonChips() {
  const s = useStore();
  const opts = [{ id: "all" as const, label: "Toți" }, ...PERSONS.map((p) => ({ id: p.id, label: p.short }))];
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
      {opts.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => s.dispatch({ type: "person", person: o.id })}
          className={cn(
            "shrink-0 rounded-full border px-3.5 py-1.5 font-mono text-xs",
            s.person === o.id ? "border-ink bg-ink text-white" : "border-border-muted bg-card text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">{children}</p>;
}

export function Card({ children, className, onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} className={cn("grid gap-3 border border-border bg-card p-4 text-left", onClick && "hover:border-primary", className)}>
      {children}
    </Tag>
  );
}
