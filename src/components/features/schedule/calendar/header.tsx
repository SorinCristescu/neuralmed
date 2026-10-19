"use client";

import * as React from "react";
import { format } from "date-fns";
import { ro } from "date-fns/locale";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Grid2x2,
  Grid3x3,
  List,
  Plus,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useCalendar } from "./context";
import { getAppointmentsBreakdown, navigateDate, rangeText } from "./helpers";
import { QuickBookDialog } from "./dialogs";
import { CalendarSettings } from "./settings";
import type { CalendarAppointment, TCalendarView } from "./types";

// Calendar header (big-calendar port): today tile, month + range navigator,
// view switch (single page — buttons set state instead of routing), physician
// filter, display settings, quick-book.

function deLinker(n: number): string {
  return n >= 20 ? "de " : "";
}

export function TodayButton() {
  const { setSelectedDate } = useCalendar();
  const today = new Date();

  return (
    <button
      className="flex size-14 flex-col items-start overflow-hidden border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      onClick={() => setSelectedDate(today)}
      aria-label="Sari la azi"
    >
      <p className="flex h-6 w-full items-center justify-center bg-primary text-center font-mono text-[11px] font-semibold uppercase tracking-[0.04em] text-primary-foreground">
        {format(today, "MMM", { locale: ro })}
      </p>
      <p className="flex w-full flex-1 items-center justify-center text-lg font-bold">
        {today.getDate()}
      </p>
    </button>
  );
}

export function DateNavigator({
  view,
  appointments,
}: {
  view: TCalendarView;
  appointments: CalendarAppointment[];
}) {
  const { selectedDate, setSelectedDate, cancelled, selectedPhysicianId } =
    useCalendar();

  const month = format(selectedDate, "MMMM", { locale: ro });
  const year = selectedDate.getFullYear();
  const breakdown = React.useMemo(
    () =>
      getAppointmentsBreakdown(
        appointments,
        // The same physician filter the drawn appointments already carry.
        cancelled.filter(
          (c) => selectedPhysicianId === "all" || c.physicianId === selectedPhysicianId,
        ),
        selectedDate,
        view,
      ),
    [appointments, cancelled, selectedPhysicianId, selectedDate, view],
  );
  const count = breakdown.total;
  const parts = [
    { n: breakdown.remaining, label: "rămase", className: "text-primary" },
    { n: breakdown.completed, label: "finalizate", className: "text-muted-foreground" },
    { n: breakdown.noShow, label: "neprezentate", className: "text-warning" },
    { n: breakdown.cancelled, label: "anulate", className: "text-destructive" },
    { n: breakdown.rescheduled, label: "mutate", className: "text-muted-foreground" },
  ];

  return (
    <div className="space-y-0.5">
      {/* One line: the date, the total, then what it is made of. Wraps only
          on a phone, where one line cannot hold it. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap sm:whitespace-nowrap">
        <span className="text-lg font-semibold capitalize">
          {month} {year}
        </span>
        <Badge variant="outline" className="px-1.5">
          {count} {deLinker(count)}programări
        </Badge>
        {/* What the total is made of. Rămase + finalizate + neprezentate add up
            to it; anulate and mutate sit alongside (a cancelled appointment
            is off the calendar, a moved one is counted in its status too). */}
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] uppercase tracking-[0.04em] sm:flex-nowrap">
          {parts.map((p, i) => (
            <span key={p.label} className="flex items-center gap-2">
              {i > 0 && (
                <span aria-hidden className="text-faint">
                  ·
                </span>
              )}
              <span className={p.n > 0 ? p.className : "text-faint"}>
                {p.n} {p.label}
              </span>
            </span>
          ))}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="size-6.5"
          aria-label="Anterior"
          onClick={() => setSelectedDate(navigateDate(selectedDate, view, "previous"))}
        >
          <ChevronLeft className="size-4" />
        </Button>

        <p className="text-sm text-muted-foreground">
          {rangeText(view, selectedDate)}
        </p>

        <Button
          variant="outline"
          size="icon"
          className="size-6.5"
          aria-label="Următor"
          onClick={() => setSelectedDate(navigateDate(selectedDate, view, "next"))}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function InitialsAvatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-6 shrink-0 items-center justify-center border border-border-muted bg-surface-card font-mono text-[10px] font-semibold text-muted-foreground",
        className,
      )}
    >
      {initials || "?"}
    </span>
  );
}

export function PhysicianSelect() {
  const { physicians, selectedPhysicianId, setSelectedPhysicianId } =
    useCalendar();

  // A solo practice has nothing to filter.
  if (physicians.length < 2) return null;

  return (
    <Select value={selectedPhysicianId} onValueChange={setSelectedPhysicianId}>
      <SelectTrigger className="flex-1 md:w-52" aria-label="Filtru medic">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        <SelectItem value="all">
          <div className="flex items-center gap-2">
            <span className="flex -space-x-2">
              {physicians.slice(0, 2).map((p) => (
                <InitialsAvatar key={p.id} name={p.name} />
              ))}
            </span>
            Toți medicii
          </div>
        </SelectItem>
        {physicians.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            <div className="flex items-center gap-2">
              <InitialsAvatar name={p.name} />
              <span className="truncate">{p.name}</span>
              {p.specialty && (
                <span className="text-xs text-faint">{p.specialty}</span>
              )}
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const VIEWS: { view: TCalendarView; label: string; icon: React.ElementType }[] = [
  { view: "day", label: "Zi", icon: List },
  { view: "week", label: "Săptămână", icon: Columns3 },
  { view: "month", label: "Lună", icon: Grid2x2 },
  { view: "year", label: "An", icon: Grid3x3 },
  { view: "agenda", label: "Agendă", icon: CalendarRange },
];

export function CalendarHeader({
  view,
  onViewChange,
  appointments,
}: {
  view: TCalendarView;
  onViewChange: (view: TCalendarView) => void;
  appointments: CalendarAppointment[];
}) {
  return (
    <div className="flex flex-col gap-4 border-b p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center gap-3">
        <TodayButton />
        <DateNavigator view={view} appointments={appointments} />
      </div>

      <div className="flex flex-col items-center gap-1.5 sm:flex-row sm:justify-between">
        <div className="flex w-full items-center gap-1.5">
          <div className="inline-flex">
            {VIEWS.map(({ view: v, label, icon: Icon }, i) => (
              <Button
                key={v}
                aria-label={`Vezi pe ${label.toLowerCase()}`}
                title={label}
                size="icon"
                variant={view === v ? "default" : "outline"}
                className={cn("[&_svg]:size-4.5", i > 0 && "-ml-px")}
                onClick={() => onViewChange(v)}
              >
                <Icon strokeWidth={1.8} />
              </Button>
            ))}
          </div>

          <PhysicianSelect />
          <CalendarSettings />
        </div>

        <QuickBookDialog>
          <Button className="w-full sm:w-auto">
            <Plus />
            Programare nouă
          </Button>
        </QuickBookDialog>
      </div>
    </div>
  );
}
