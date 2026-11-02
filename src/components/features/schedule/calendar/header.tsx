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
import { Hint } from "@/components/ui/hint";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useCalendar } from "./context";
import { getAppointmentsCount, navigateDate, rangeText, stepHint } from "./helpers";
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
    // Bottom: the tile heads the toolbar under the top bar.
    <Hint text="Mergeți la ziua de azi" side="bottom">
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
    </Hint>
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
        <Hint text={stepHint(view, "previous")} side="bottom">
          <Button
            variant="outline"
            size="icon"
            className="size-6.5"
            aria-label="Anterior"
            onClick={() => setSelectedDate(navigateDate(selectedDate, view, "previous"))}
          >
            <ChevronLeft className="size-4" />
          </Button>
        </Hint>

        <p className="text-sm text-muted-foreground">
          {rangeText(view, selectedDate)}
        </p>

        <Hint text={stepHint(view, "next")} side="bottom">
          <Button
            variant="outline"
            size="icon"
            className="size-6.5"
            aria-label="Următor"
            onClick={() => setSelectedDate(navigateDate(selectedDate, view, "next"))}
          >
            <ChevronRight className="size-4" />
          </Button>
        </Hint>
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

/** Programări › «Video» (#252, Q-D2): shown only when the cabinet has a video visit type. */
export function ModalitySelect() {
  const { visitTypes, modalityFilter, setModalityFilter } = useCalendar();
  if (!visitTypes.some((v) => v.modality === "video")) return null;
  return (
    <Select value={modalityFilter} onValueChange={(v) => setModalityFilter(v as "all" | "office" | "video")}>
      <Hint text="Arătați toate programările, doar cele la cabinet sau doar teleconsultațiile" side="bottom">
        <SelectTrigger className="flex-1 md:w-40" aria-label="Filtru: la cabinet sau video" data-doc="filtru-video">
          <SelectValue />
        </SelectTrigger>
      </Hint>
      <SelectContent align="end">
        <SelectItem value="all">Toate</SelectItem>
        <SelectItem value="office">La cabinet</SelectItem>
        <SelectItem value="video">Video</SelectItem>
      </SelectContent>
    </Select>
  );
}

export function PhysicianSelect() {
  const { physicians, selectedPhysicianId, setSelectedPhysicianId } =
    useCalendar();

  // A solo practice has nothing to filter.
  if (physicians.length < 2) return null;

  return (
    <Select value={selectedPhysicianId} onValueChange={setSelectedPhysicianId}>
      <Hint text="Arătați programările unui singur medic sau ale tuturor" side="bottom">
        <SelectTrigger className="flex-1 md:w-52" aria-label="Filtru medic">
          <SelectValue />
        </SelectTrigger>
      </Hint>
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
      <Hint text="Programați acum un pacient venit fără programare" side="bottom">
        <Button variant="outline" className="flex-1 sm:flex-none">
          <DoorOpen />
          Pacient sosit
        </Button>
      </Hint>
    </DirectArrivalDialog>
  );
}

const VIEWS: { view: TCalendarView; label: string; hint: string; icon: React.ElementType }[] = [
  { view: "day", label: "Zi", hint: "Zi: programările unei zile, pe ore", icon: List },
  { view: "week", label: "Săptămână", hint: "Săptămână: șapte zile, pe ore", icon: Columns3 },
  { view: "month", label: "Lună", hint: "Lună: toată luna, pe zile", icon: Grid2x2 },
  { view: "year", label: "An", hint: "An: cele 12 luni, cu zilele care au programări", icon: Grid3x3 },
  { view: "agenda", label: "Agendă", hint: "Agendă: lista programărilor, în ordine", icon: CalendarRange },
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
            {VIEWS.map(({ view: v, label, hint, icon: Icon }, i) => (
              <Hint key={v} text={hint} side="bottom">
                <Button
                  aria-label={`Vezi pe ${label.toLowerCase()}`}
                  size="icon"
                  variant={view === v ? "default" : "outline"}
                  className={cn("[&_svg]:size-4.5", i > 0 && "-ml-px")}
                  onClick={() => onViewChange(v)}
                >
                  <Icon strokeWidth={1.8} />
                </Button>
              </Hint>
            ))}
          </div>

          <ModalitySelect />
          <PhysicianSelect />
          <CalendarSettings />
        </div>

        <div className="flex w-full gap-2 sm:w-auto">
          <DirectArrivalButton />
          <QuickBookDialog>
            <Hint text="Alegeți pacientul, medicul, ziua și ora" side="bottom" align="end">
              <Button className="flex-1 sm:flex-none">
                <Plus />
                Programare nouă
              </Button>
            </Hint>
          </QuickBookDialog>
        </div>
      </div>
    </div>
  );
}
