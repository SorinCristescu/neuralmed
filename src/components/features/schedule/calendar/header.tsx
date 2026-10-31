"use client";

import * as React from "react";
import { format } from "date-fns";
import { ro } from "date-fns/locale";
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Columns3,
  DoorOpen,
  Grid2x2,
  Grid3x3,
  List,
  Plus,
} from "lucide-react";

import { appNow } from "@/lib/datetime";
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
import { getAppointmentsCount, navigateDate, rangeText } from "./helpers";
import { DirectArrivalDialog } from "../DirectArrivalDialog";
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
  const today = appNow();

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
  const { selectedDate, setSelectedDate } = useCalendar();

  const month = format(selectedDate, "MMMM", { locale: ro });
  const year = selectedDate.getFullYear();
  const count = React.useMemo(
    () => getAppointmentsCount(appointments, selectedDate, view),
    [appointments, selectedDate, view],
  );

  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-2">
        <span className="text-lg font-semibold capitalize">
          {month} {year}
        </span>
        <Badge variant="outline" className="px-1.5">
          {count} {deLinker(count)}programări
        </Badge>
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

// «Pacient sosit» (ticket #10): a Venit direct patient booked now, on the calendar's own
// physicians and visit types; the calendar refetches once it is booked.
function DirectArrivalButton() {
  const { physicians, visitTypes, selectedPhysicianId, refresh } = useCalendar();
  return (
    <DirectArrivalDialog
      physicians={physicians}
      visitTypes={visitTypes}
      defaultPhysicianId={selectedPhysicianId !== "all" ? selectedPhysicianId : undefined}
      onBooked={refresh}
    >
      <Button variant="outline" className="flex-1 sm:flex-none">
        <DoorOpen />
        Pacient sosit
      </Button>
    </DirectArrivalDialog>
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

        <div className="flex w-full gap-2 sm:w-auto">
          <DirectArrivalButton />
          <QuickBookDialog>
            {/* bg-clip-border: the fill reaches under the transparent border, so it
                looks as tall as the outlined «Pacient sosit» beside it. */}
            <Button className="flex-1 bg-clip-border sm:flex-none">
              <Plus />
              Programare nouă
            </Button>
          </QuickBookDialog>
        </div>
      </div>
    </div>
  );
}
