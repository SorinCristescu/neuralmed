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
//
// Fitting the width: the header is a container, sized by the calendar column
// (the sidebar may be open or collapsed), not by the window.
// - From 96rem: everything on one row, full size.
// - From 72rem (a 1440px screen with the sidebar open): still one row,
//   compact (smaller text, buttons and selects).
// - Below 72rem: two rows. The date and the two actions on top; the views
//   and filters under them, both rows aligned right. Nothing runs off the page.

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
    <div className="min-w-0 space-y-0.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="whitespace-nowrap text-base font-semibold capitalize @min-[96rem]:text-lg">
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

        <p className="whitespace-nowrap text-xs text-muted-foreground @min-[96rem]:text-sm">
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

// Smaller text in the compact band only; the two-row layout has room for full size.
const COMPACT_TEXT = "@min-[72rem]:text-xs @min-[96rem]:text-sm";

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
        <SelectTrigger className={cn("w-auto min-w-28 flex-1 @min-[40rem]:w-40 @min-[40rem]:flex-none @min-[72rem]:w-28 @min-[96rem]:w-40", COMPACT_TEXT)} aria-label="Filtru: la cabinet sau video" data-doc="filtru-video">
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
        <SelectTrigger className={cn("w-auto min-w-28 flex-1 @min-[40rem]:w-52 @min-[40rem]:flex-none @min-[72rem]:w-44 @min-[96rem]:w-52", COMPACT_TEXT)} aria-label="Filtru medic">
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
        <Button variant="outline" className={cn("flex-1 @min-[40rem]:flex-none", COMPACT_TEXT)}>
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
    <div className="@container border-b">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 @min-[72rem]:gap-x-3 @min-[96rem]:gap-x-4">
        <div className="order-1 flex max-w-full items-center gap-3 @min-[72rem]:shrink-0">
          <TodayButton />
          <DateNavigator view={view} appointments={appointments} />
        </div>

        <div className="order-3 flex w-full flex-wrap items-center gap-1.5 @min-[40rem]:flex-nowrap @min-[40rem]:justify-end @min-[72rem]:order-2 @min-[72rem]:ml-auto @min-[72rem]:w-auto">
          <div className="inline-flex shrink-0">
            {VIEWS.map(({ view: v, label, hint, icon: Icon }, i) => (
              <Hint key={v} text={hint} side="bottom">
                <Button
                  aria-label={`Vezi pe ${label.toLowerCase()}`}
                  size="icon"
                  variant={view === v ? "default" : "outline"}
                  className={cn("[&_svg]:size-4.5 @min-[72rem]:size-7 @min-[72rem]:[&_svg]:size-4 @min-[96rem]:size-8 @min-[96rem]:[&_svg]:size-4.5", i > 0 && "-ml-px")}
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

        <div className="order-2 ml-auto flex w-full gap-2 @min-[40rem]:w-auto @min-[72rem]:order-3 @min-[72rem]:ml-0">
          <DirectArrivalButton />
          <QuickBookDialog>
            <Hint text="Alegeți pacientul, medicul, ziua și ora" side="bottom" align="end">
              <Button className={cn("flex-1 @min-[40rem]:flex-none", COMPACT_TEXT)}>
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
