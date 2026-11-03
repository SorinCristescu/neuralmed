import { ViewTransition } from "react";
import Link from "next/link";
import { CalendarDays, ChevronRight } from "lucide-react";

import type { PortalAppointment } from "@/features/portal/server/appointments";
import { JOIN_CLOSES_AFTER_MINUTES } from "@/features/telemedicine/call-window";
import type { PortalPerson } from "@/features/portal/server/practices";
import { formatAppTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";

// The portal's pieces (#142, DESIGN.md § 14): grouped lists, cards, the
// family folder, the appointment card. Server-safe: no state, no hooks.

// ── The family's colours ────────────────────────────────────────────────────

const FAMILY = ["rose", "sky", "olive", "plum"] as const;
export type FamilyColor = (typeof FAMILY)[number];

/** One colour per person, in the family's order (the holder first). */
export function colorOf(people: { id: string }[], id: string): FamilyColor {
  const i = Math.max(0, people.findIndex((p) => p.id === id));
  return FAMILY[i % FAMILY.length];
}
export const fam = (c: FamilyColor) => `var(--fam-${c})`;
export const famInk = (c: FamilyColor) => `var(--fam-${c}-ink)`;
export const famSoft = (c: FamilyColor) => `var(--fam-${c}-soft)`;

export const relationLabel = (p: Pick<PortalPerson, "relation">) => (p.relation === "self" ? "Eu" : "În grija mea");
const firstName = (fullName: string) => fullName.split(" ")[0] ?? fullName;

// ── Lists and cards ─────────────────────────────────────────────────────────

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      <h2 className="px-1 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground lg:px-0">{title}</h2>
      {children}
    </section>
  );
}

/** An inset list on the phone, the ruled list on desktop. */
export function List({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-px overflow-hidden rounded-[var(--r-card)] border border-border-muted bg-border-muted">{children}</div>;
}

export function Row({
  title,
  subtitle,
  meta,
  leading,
  href,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  meta?: React.ReactNode;
  leading?: React.ReactNode;
  /** A pushed screen: the row opens it with the forward slide. */
  href?: string;
}) {
  const inner = (
    <>
      {leading}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        {subtitle && <span className="text-xs leading-snug text-muted-foreground">{subtitle}</span>}
      </span>
      {meta && <span className="nmp-num shrink-0 text-right font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">{meta}</span>}
      {href && <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/60" />}
    </>
  );
  const cls = "flex min-h-[52px] w-full items-center gap-3 bg-card px-4 py-3 text-left";
  return href ? (
    <Link href={href} transitionTypes={["nav-forward"]} className={cn(cls, "transition-colors duration-150 hover:bg-[var(--p-press)] active:bg-[var(--p-press)]")}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[var(--r-card)] border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">{children}</p>;
}

export function Badge({ tone, children }: { tone: "primary" | "success" | "muted" | "danger"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--r-badge)] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.04em]",
        tone === "primary" && "border-primary/40 bg-primary/10 text-primary",
        tone === "success" && "border-success/40 bg-success/10 text-success",
        tone === "danger" && "border-destructive/40 bg-destructive/10 text-danger-strong",
        tone === "muted" && "border-border-muted bg-surface-card text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

export function Avatar({ name, color, size = "md" }: { name: string; color?: FamilyColor; size?: "md" | "xl" }) {
  const initials = name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("");
  return (
    <span
      aria-hidden
      style={color ? { background: fam(color) } : undefined}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-mono font-medium text-white",
        !color && "bg-ink",
        size === "md" ? "size-9 text-[11px]" : "size-16 text-lg",
      )}
    >
      {initials}
    </span>
  );
}

/**
 * Links that switch a view in place (a screen's parts, a filter): a segmented
 * control, or (`size="sm"`) small pills for a second level. Each option is a
 * URL, so the choice survives a reload and the back button.
 */
export function LinkSegments({ options, size = "md" }: { options: { label: string; href: string; on: boolean }[]; size?: "md" | "sm" }) {
  if (size === "sm") {
    return (
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <Link
            key={o.href}
            href={o.href}
            replace
            scroll={false}
            aria-current={o.on ? "page" : undefined}
            className={cn(
              "flex min-h-8 items-center rounded-[var(--r-chip)] px-3 font-mono text-xs transition-colors duration-150",
              o.on ? "bg-ink text-white dark:bg-white dark:text-ink" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </Link>
        ))}
      </div>
    );
  }
  return (
    <div className="grid rounded-[var(--r-seg)] bg-surface-deep/70 p-0.5 lg:border lg:border-border lg:bg-surface-card" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <Link
          key={o.href}
          href={o.href}
          replace
          scroll={false}
          aria-current={o.on ? "page" : undefined}
          className={cn(
            "flex min-h-9 items-center justify-center truncate px-2 font-mono text-xs uppercase tracking-[0.04em] transition-colors duration-150",
            o.on
              ? "rounded-[calc(var(--r-seg)-2px)] bg-card text-foreground shadow-[0_1px_3px_rgba(0,0,0,0.12)] lg:rounded-none lg:bg-ink lg:text-white lg:shadow-none"
              : "text-muted-foreground lg:text-foreground",
          )}
        >
          {o.label}
        </Link>
      ))}
    </div>
  );
}

/** Everyone, or one person, each in their colour. */
export function PersonChips({ people, current, hrefFor }: { people: PortalPerson[]; current: string | null; hrefFor: (id: string | null) => string }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:px-0">
      {[{ id: null as string | null, label: "Toți" }, ...people.map((p) => ({ id: p.id, label: firstName(p.fullName) }))].map((o) => {
        const on = current === o.id;
        const color = o.id ? colorOf(people, o.id) : null;
        return (
          <Link
            key={o.id ?? "all"}
            href={hrefFor(o.id)}
            replace
            scroll={false}
            aria-current={on ? "page" : undefined}
            style={on && color ? { background: fam(color), borderColor: fam(color) } : undefined}
            className={cn(
              "flex min-h-9 shrink-0 items-center gap-1.5 rounded-[var(--r-chip)] border px-3.5 font-mono text-xs transition-colors duration-150",
              on ? "border-ink bg-ink text-white" : "border-border-muted bg-card text-foreground",
            )}
          >
            {color && !on && <span className="size-2 rounded-full" style={{ background: fam(color) }} />}
            {o.label}
          </Link>
        );
      })}
    </div>
  );
}

// ── Appointments ────────────────────────────────────────────────────────────

export const STATUS: Record<PortalAppointment["status"], { label: string; tone: "primary" | "success" | "muted" | "danger" }> = {
  booked: { label: "Programată", tone: "primary" },
  confirmed: { label: "Confirmată", tone: "success" },
  completed: { label: "Încheiată", tone: "muted" },
  no_show: { label: "Ratată", tone: "muted" },
  cancelled: { label: "Anulată", tone: "danger" },
};

/** Still ahead, or a Teleconsultație whose way in is still open (30 minutes past its end). */
export const isUpcoming = (a: PortalAppointment, now = Date.now()) =>
  (a.status === "booked" || a.status === "confirmed") &&
  new Date(a.endsAt).getTime() + (a.modality === "video" ? JOIN_CLOSES_AFTER_MINUTES * 60_000 : 0) >= now;

/** A Programare in a list; it opens the Programare, with its buttons (#86). */
export function AppointmentCard({ a, people, showPerson = true }: { a: PortalAppointment; people: PortalPerson[]; showPerson?: boolean }) {
  const color = colorOf(people, a.patientId);
  const person = people.find((p) => p.id === a.patientId);
  const st = STATUS[a.status];
  return (
    <Link
      href={`/portal/programari/${a.id}`}
      transitionTypes={["nav-forward"]}
      className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 rounded-[var(--r-card)] border border-border-muted bg-card p-4 transition-colors duration-150 hover:border-primary active:bg-[var(--p-press)] lg:border-border"
    >
      <span className="nmp-num grid w-14 justify-items-center rounded-[var(--r-ctl)] py-2" style={{ background: famSoft(color), color: famInk(color) }}>
        <span className="font-sans text-2xl font-bold leading-none">{formatAppTime(a.startsAt, "d")}</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.04em]">{formatAppTime(a.startsAt, "LLL")}</span>
      </span>
      <span className="grid min-w-0 gap-1">
        <span className="flex items-start justify-between gap-2">
          <span className="font-sans text-base font-semibold leading-snug tracking-tight">{a.visitTypeName}</span>
          <Badge tone={st.tone}>{st.label}</Badge>
        </span>
        <span className="nmp-num font-mono text-xs">{formatAppTime(a.startsAt, "EEEE, d MMMM, 'ora' HH:mm")}</span>
        <span className="truncate text-xs text-muted-foreground">
          {a.practiceName} · {a.physicianName}
        </span>
        {showPerson && person && (
          <span className="mt-1 inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
            <span className="size-2 rounded-full" style={{ background: fam(color) }} />
            {firstName(person.fullName)}
          </span>
        )}
        {(a.canConfirm || a.canChange) && (
          <span className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] text-primary">
            {a.canConfirm ? "Confirmați prezența" : "Mutați sau anulați"}
            <ChevronRight className="size-3" aria-hidden />
          </span>
        )}
      </span>
    </Link>
  );
}

// ── The family folder ───────────────────────────────────────────────────────

/** A person's folder: their colour on the tab, their next appointment, their cabinets. */
export function Folder({ person, people, next }: { person: PortalPerson; people: PortalPerson[]; next?: PortalAppointment }) {
  const color = colorOf(people, person.id);
  return (
    <div className="grid grid-rows-[auto_1fr]">
      <span className="flex w-fit items-center gap-2 rounded-t-[var(--r-ctl)] px-3.5 pb-1.5 pt-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-white" style={{ background: fam(color) }}>
        {firstName(person.fullName)}
        <span className="font-normal normal-case tracking-normal">{relationLabel(person).toLowerCase()}</span>
      </span>
      <ViewTransition name={`person-${person.id}`} share="morph">
        <Link
          href={`/portal/persoana/${person.id}`}
          transitionTypes={["nav-forward"]}
          className="grid content-start gap-4 rounded-[var(--r-card)] rounded-tl-none border border-border-muted bg-card p-4 transition-colors duration-150 hover:border-primary active:bg-[var(--p-press)] lg:border-border"
        >
          <span className="flex items-center justify-between gap-3">
            <span className="font-sans text-xl font-semibold tracking-tight">{person.fullName}</span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground/60" />
          </span>
          {next ? (
            <span className="flex items-center gap-3 rounded-[var(--r-ctl)] bg-[var(--p-tile)] px-3 py-2.5">
              <CalendarDays aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="grid min-w-0">
                <span className="truncate text-sm font-medium">{next.visitTypeName}</span>
                <span className="nmp-num font-mono text-[11px] text-muted-foreground">{formatAppTime(next.startsAt, "EEEE, d MMMM, 'ora' HH:mm")}</span>
              </span>
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">Nicio programare viitoare</span>
          )}
          {person.practices.length > 0 && <span className="font-mono text-[11px] text-muted-foreground">{person.practices.map((c) => c.name).join(" · ")}</span>}
        </Link>
      </ViewTransition>
    </div>
  );
}
