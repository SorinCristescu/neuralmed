"use client";

import * as React from "react";
import {
  addDays,
  areIntervalsOverlapping,
  differenceInDays,
  differenceInMinutes,
  endOfDay,
  endOfWeek,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  isWithinInterval,
  parseISO,
  startOfDay,
  startOfWeek,
} from "date-fns";
import { ro } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, UserRound } from "lucide-react";

import { appNow, isAppToday } from "@/lib/datetime";
import { ReadinessBadge } from "@/components/features/onboarding/OutstandingWork";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";
import { useCalendar } from "./context";
import { DraggableAppointment, DroppableTimeBlock } from "./dnd";
import { AppointmentDetailsDialog, QuickBookDialog } from "./dialogs";
import { ChannelIcon, EventDot, eventColorKey, eventColorVariants, VideoMark } from "./event-styles";
import { appointmentCardHint, confirmationAlertClass } from "./helpers";
import { useConfirmationAlert } from "./use-now";
import {
  WEEK_OPTS,
  getCalendarCells,
  getCurrentAppointments,
  getEventBlockStyle,
  getVisibleHours,
  groupAppointments,
  isWorkingHour,
} from "./helpers";
import { AppointmentBadge } from "./month-view";
import { STATUS_COLOR, type CalendarAppointment } from "./types";

// Week + day views (big-calendar port): hour grid with 15-minute droppable /
// clickable blocks (click quick-books that slot), packed overlap columns,
// live now-line, working-hours shading, multi-day rows. Day view keeps the
// original's sidebar: a mini month calendar + the "happening now" panel.

const HOUR_PX = 96;

function AppointmentBlock({ appointment }: { appointment: CalendarAppointment }) {
  const { badgeVariant } = useCalendar();

  const start = parseISO(appointment.startsAt);
  const end = parseISO(appointment.endsAt);
  const durationInMinutes = differenceInMinutes(end, start);
  const heightInPixels = (durationInMinutes / 60) * HOUR_PX - 8;

  const color = eventColorKey(STATUS_COLOR[appointment.status], badgeVariant);
  const alert = useConfirmationAlert(appointment);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (e.currentTarget instanceof HTMLElement) e.currentTarget.click();
    }
  };

  return (
    <DraggableAppointment appointment={appointment}>
      <AppointmentDetailsDialog appointment={appointment}>
        <Hint text={appointmentCardHint(appointment, alert, "hour")}>
          <div
            role="button"
            tabIndex={0}
            onKeyDown={onKeyDown}
            // Read by the Documentație capture (scripts/docs/ecrane/programari.ts)
            // to find a booked appointment and set the clock around it.
            data-doc-status={appointment.status}
            data-doc-start={appointment.startsAt}
            // The assistant's guided tours point here (docs <Pas tinta>): only an
            // appointment starting soon is one to confirm; a missed one is not.
            data-doc={alert === "call" ? "programare-neconfirmata" : "card-programare"}
            style={{ height: `${heightInPixels}px` }}
            className={cn(
              "flex select-none flex-col gap-0.5 truncate whitespace-nowrap border px-2 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              eventColorVariants({ color }),
              confirmationAlertClass(alert),
              durationInMinutes < 35 && "justify-center py-0",
            )}
          >
            <div className="flex items-center gap-1.5 truncate">
              {["mixed", "dot"].includes(badgeVariant) && (
                <EventDot className="event-dot shrink-0" />
              )}
              <p className="truncate font-semibold">{appointment.patientName}</p>
              {/* The forms' state (#106): ■ ready, ▶ waiting, ▲ at the cabinet. */}
              <ReadinessBadge row={appointment.forms} compact className="ml-auto" />
              <VideoMark modality={appointment.modality} className={cn("size-3 shrink-0 text-primary", !appointment.forms?.total && "ml-auto")} />
              <ChannelIcon
                channel={appointment.channel}
                className={cn("size-3 shrink-0", !appointment.forms?.total && appointment.modality !== "video" && "ml-auto")}
              />
            </div>

            {durationInMinutes > 25 && (
              <p>
                {format(start, "HH:mm")} – {format(end, "HH:mm")}
              </p>
            )}
          </div>
        </Hint>
      </AppointmentDetailsDialog>
    </DraggableAppointment>
  );
}

function CalendarTimeline({
  firstVisibleHour,
  lastVisibleHour,
}: {
  firstVisibleHour: number;
  lastVisibleHour: number;
}) {
  const [currentTime, setCurrentTime] = React.useState(appNow);

  React.useEffect(() => {
    const timer = setInterval(() => setCurrentTime(appNow()), 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  const currentHour = currentTime.getHours();
  if (currentHour < firstVisibleHour || currentHour >= lastVisibleHour) {
    return null;
  }

  const minutes = currentHour * 60 + currentTime.getMinutes();
  const visibleStart = firstVisibleHour * 60;
  const top =
    ((minutes - visibleStart) / (lastVisibleHour * 60 - visibleStart)) * 100;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 z-50 border-t border-primary"
      style={{ top: `${top}%` }}
    >
      <div className="absolute left-0 top-0 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
      <div className="absolute -left-18 flex w-16 -translate-y-1/2 justify-end bg-background pr-1 font-mono text-xs font-medium text-primary">
        {format(currentTime, "HH:mm")}
      </div>
    </div>
  );
}

// The 4 clickable/droppable 15-minute strips inside one hour cell.
function HourBlocks({ day, hour }: { day: Date; hour: number }) {
  return (
    <>
      {[0, 15, 30, 45].map((minute) => (
        <DroppableTimeBlock key={minute} date={day} hour={hour} minute={minute}>
          <QuickBookDialog startDate={day} startTime={{ hour, minute }}>
            <Hint
              text={`Programați la ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`}
              align="start"
            >
              <div
                className="absolute inset-x-0 h-[24px] cursor-pointer transition-colors hover:bg-accent"
                style={{ top: `${(minute / 15) * 24}px` }}
                aria-label={`Programează la ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`}
              />
            </Hint>
          </QuickBookDialog>
        </DroppableTimeBlock>
      ))}
    </>
  );
}

function WeekMultiDayRow({
  selectedDate,
  multiDayAppointments,
}: {
  selectedDate: Date;
  multiDayAppointments: CalendarAppointment[];
}) {
  const weekStart = startOfWeek(selectedDate, WEEK_OPTS);
  const weekEnd = endOfWeek(selectedDate, WEEK_OPTS);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  // No manual useMemo: weekStart/weekEnd are fresh Dates each render, which
  // defeats memo deps — the React Compiler memoizes this whole component.
  const processed = multiDayAppointments
    .map((a) => {
      const start = parseISO(a.startsAt);
      const end = parseISO(a.endsAt);
      const adjustedStart = isBefore(start, weekStart) ? weekStart : start;
      const adjustedEnd = isAfter(end, weekEnd) ? weekEnd : end;
      return {
        ...a,
        adjustedStart,
        adjustedEnd,
        startIndex: differenceInDays(adjustedStart, weekStart),
        endIndex: differenceInDays(adjustedEnd, weekStart),
      };
    })
    .sort(
      (a, b) =>
        a.adjustedStart.getTime() - b.adjustedStart.getTime() ||
        b.endIndex - b.startIndex - (a.endIndex - a.startIndex),
    );

  const rows: (typeof processed)[] = [];
  for (const item of processed) {
    let rowIndex = rows.findIndex((row) =>
      row.every((e) => e.endIndex < item.startIndex || e.startIndex > item.endIndex),
    );
    if (rowIndex === -1) {
      rowIndex = rows.length;
      rows.push([]);
    }
    rows[rowIndex].push(item);
  }

  if (processed.length === 0) return null;

  return (
    <div className="max-sm:hidden overflow-hidden sm:flex">
      <div className="w-18 border-b" />
      <div className="grid flex-1 grid-cols-7 divide-x border-b border-l">
        {weekDays.map((day, dayIndex) => (
          <div key={day.toISOString()} className="flex h-full flex-col gap-1 py-1">
            {rows.map((row, rowIndex) => {
              const item = row.find(
                (e) => e.startIndex <= dayIndex && e.endIndex >= dayIndex,
              );
              if (!item) return <div key={`${rowIndex}-${dayIndex}`} className="h-6.5" />;

              let position: "first" | "middle" | "last" | "none" = "none";
              if (dayIndex === item.startIndex && dayIndex === item.endIndex)
                position = "none";
              else if (dayIndex === item.startIndex) position = "first";
              else if (dayIndex === item.endIndex) position = "last";
              else position = "middle";

              return (
                <AppointmentBadge
                  key={`${item.id}-${dayIndex}`}
                  appointment={item}
                  cellDate={startOfDay(day)}
                  position={position}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function DayMultiDayRow({
  selectedDate,
  multiDayAppointments,
}: {
  selectedDate: Date;
  multiDayAppointments: CalendarAppointment[];
}) {
  const dayStart = startOfDay(selectedDate);
  const dayEnd = endOfDay(selectedDate);

  const inDay = multiDayAppointments
    .filter((a) => {
      const start = parseISO(a.startsAt);
      const end = parseISO(a.endsAt);
      return (
        isWithinInterval(dayStart, { start, end }) ||
        isWithinInterval(dayEnd, { start, end }) ||
        (start <= dayStart && end >= dayEnd)
      );
    })
    .sort(
      (a, b) =>
        differenceInDays(parseISO(b.endsAt), parseISO(b.startsAt)) -
        differenceInDays(parseISO(a.endsAt), parseISO(a.startsAt)),
    );

  if (inDay.length === 0) return null;

  return (
    <div className="flex border-b">
      <div className="w-18" />
      <div className="flex flex-1 flex-col gap-1 border-l py-1">
        {inDay.map((a) => {
          const start = startOfDay(parseISO(a.startsAt));
          const end = startOfDay(parseISO(a.endsAt));
          const totalDays = differenceInDays(end, start) + 1;
          const currentDay = differenceInDays(startOfDay(selectedDate), start) + 1;
          return (
            <AppointmentBadge
              key={a.id}
              appointment={a}
              cellDate={selectedDate}
              currentDay={currentDay}
              totalDays={totalDays}
            />
          );
        })}
      </div>
    </div>
  );
}

// Packed hour grid for ONE day column (shared by week + day views).
function DayColumn({
  day,
  hours,
  singleDayAppointments,
  earliestEventHour,
  latestEventHour,
}: {
  day: Date;
  hours: number[];
  singleDayAppointments: CalendarAppointment[];
  earliestEventHour: number;
  latestEventHour: number;
}) {
  const { workingHours } = useCalendar();

  const dayAppointments = singleDayAppointments.filter(
    (a) =>
      isSameDay(parseISO(a.startsAt), day) || isSameDay(parseISO(a.endsAt), day),
  );
  const grouped = groupAppointments(dayAppointments);

  return (
    <div className="relative">
      {hours.map((hour, index) => (
        <div
          key={hour}
          className={cn(
            "relative",
            !isWorkingHour(day, hour, workingHours) && "bg-surface-card/60",
          )}
          style={{ height: `${HOUR_PX}px` }}
        >
          {index !== 0 && (
            <div className="pointer-events-none absolute inset-x-0 top-0 border-b" />
          )}
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-b border-dashed border-border-muted" />
          <HourBlocks day={day} hour={hour} />
        </div>
      ))}

      {grouped.map((group, groupIndex) =>
        group.map((appointment) => {
          let style = getEventBlockStyle(
            appointment,
            day,
            groupIndex,
            grouped.length,
            { from: earliestEventHour, to: latestEventHour },
          );
          const hasOverlap = grouped.some(
            (otherGroup, otherIndex) =>
              otherIndex !== groupIndex &&
              otherGroup.some((other) =>
                areIntervalsOverlapping(
                  { start: parseISO(appointment.startsAt), end: parseISO(appointment.endsAt) },
                  { start: parseISO(other.startsAt), end: parseISO(other.endsAt) },
                ),
              ),
          );
          if (!hasOverlap) style = { ...style, width: "100%", left: "0%" };

          return (
            <div key={appointment.id} className="absolute p-1" style={style}>
              <AppointmentBlock appointment={appointment} />
            </div>
          );
        }),
      )}
    </div>
  );
}

function HoursColumn({ hours }: { hours: number[] }) {
  return (
    <div className="relative w-18 shrink-0">
      {hours.map((hour, index) => (
        <div key={hour} className="relative" style={{ height: `${HOUR_PX}px` }}>
          <div className="absolute -top-3 right-2 flex h-6 items-center">
            {index !== 0 && (
              <span className="font-mono text-xs text-muted-foreground">
                {String(hour).padStart(2, "0")}:00
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function CalendarWeekView({
  singleDayAppointments,
  multiDayAppointments,
}: {
  singleDayAppointments: CalendarAppointment[];
  multiDayAppointments: CalendarAppointment[];
}) {
  const { selectedDate, visibleHours } = useCalendar();

  const { hours, earliestEventHour, latestEventHour } = getVisibleHours(
    visibleHours,
    singleDayAppointments,
  );
  const weekStart = startOfWeek(selectedDate, WEEK_OPTS);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <>
      <div className="flex flex-col items-center justify-center border-b py-4 text-sm text-muted-foreground sm:hidden">
        <p>Vederea săptămânală nu este disponibilă pe ecrane mici.</p>
        <p>Folosiți vederea pe zi sau pe lună.</p>
      </div>

      <div className="max-sm:hidden flex-col sm:flex">
        <div>
          <WeekMultiDayRow
            selectedDate={selectedDate}
            multiDayAppointments={multiDayAppointments}
          />

          <div className="relative z-20 flex border-b">
            <div className="w-18" />
            <div className="grid flex-1 grid-cols-7 divide-x border-l">
              {weekDays.map((day) => (
                <span
                  key={day.toISOString()}
                  className={cn(
                    "py-2 text-center text-xs font-medium capitalize text-muted-foreground",
                    isAppToday(day) && "font-semibold text-primary",
                  )}
                >
                  {format(day, "EEE", { locale: ro })}{" "}
                  <span
                    className={cn(
                      "ml-1 font-semibold text-foreground",
                      isAppToday(day) && "text-primary",
                    )}
                  >
                    {format(day, "d")}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="h-[736px] overflow-y-auto">
          <div className="flex">
            <HoursColumn hours={hours} />
            <div className="relative flex-1 border-l">
              <div className="grid grid-cols-7 divide-x">
                {weekDays.map((day) => (
                  <DayColumn
                    key={day.toISOString()}
                    day={day}
                    hours={hours}
                    singleDayAppointments={singleDayAppointments}
                    earliestEventHour={earliestEventHour}
                    latestEventHour={latestEventHour}
                  />
                ))}
              </div>
              <CalendarTimeline
                firstVisibleHour={earliestEventHour}
                lastVisibleHour={latestEventHour}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// Mini month calendar for the day-view sidebar (replaces react-day-picker —
// same helper grid the month view uses).
function MiniCalendar() {
  const { selectedDate, setSelectedDate } = useCalendar();
  const [viewMonth, setViewMonth] = React.useState(selectedDate);

  // Follow the outer selected date (render-phase adjust — the React-blessed
  // "derived state reset" pattern, no effect needed).
  const [lastSelected, setLastSelected] = React.useState(selectedDate);
  if (lastSelected !== selectedDate) {
    setLastSelected(selectedDate);
    setViewMonth(selectedDate);
  }

  const cells = React.useMemo(() => getCalendarCells(viewMonth), [viewMonth]);

  return (
    <div className="w-fit p-3">
      <div className="mb-2 flex items-center justify-between">
        <Hint text="Luna anterioară">
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Luna anterioară"
            onClick={() =>
              setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))
            }
          >
            <ChevronLeft className="size-4" />
          </Button>
        </Hint>
        <p className="text-sm font-semibold capitalize">
          {format(viewMonth, "MMMM yyyy", { locale: ro })}
        </p>
        <Hint text="Luna următoare">
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            aria-label="Luna următoare"
            onClick={() =>
              setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))
            }
          >
            <ChevronRight className="size-4" />
          </Button>
        </Hint>
      </div>

      <div className="grid grid-cols-7 gap-0.5 text-center">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
          <span key={i} className="text-[10px] font-medium text-faint">
            {d}
          </span>
        ))}
        {cells.map((cell) => (
          <Hint key={cell.date.toISOString()} text={`Mergeți la ${format(cell.date, "d MMMM", { locale: ro })}`}>
            <button
              onClick={() => setSelectedDate(cell.date)}
              aria-label={format(cell.date, "d MMMM yyyy", { locale: ro })}
              className={cn(
                "flex size-7 items-center justify-center text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                !isSameMonth(cell.date, viewMonth) && "text-faint",
                isSameDay(cell.date, selectedDate) &&
                  "bg-primary font-semibold text-primary-foreground hover:bg-primary",
                isAppToday(cell.date) &&
                  !isSameDay(cell.date, selectedDate) &&
                  "font-bold text-primary",
              )}
            >
              {cell.day}
            </button>
          </Hint>
        ))}
      </div>
    </div>
  );
}

export function CalendarDayView({
  singleDayAppointments,
  multiDayAppointments,
}: {
  singleDayAppointments: CalendarAppointment[];
  multiDayAppointments: CalendarAppointment[];
}) {
  const { selectedDate, visibleHours } = useCalendar();

  const { hours, earliestEventHour, latestEventHour } = getVisibleHours(
    visibleHours,
    singleDayAppointments,
  );
  const currentAppointments = getCurrentAppointments(singleDayAppointments);

  return (
    <div className="flex">
      <div className="flex flex-1 flex-col">
        <div>
          <DayMultiDayRow
            selectedDate={selectedDate}
            multiDayAppointments={multiDayAppointments}
          />

          <div className="relative z-20 flex border-b">
            <div className="w-18" />
            <span className="flex-1 border-l py-2 text-center text-xs font-medium capitalize text-muted-foreground">
              {format(selectedDate, "EEE", { locale: ro })}{" "}
              <span className="font-semibold text-foreground">
                {format(selectedDate, "d")}
              </span>
            </span>
          </div>
        </div>

        <div className="h-[800px] overflow-y-auto">
          <div className="flex">
            <HoursColumn hours={hours} />
            <div className="relative flex-1 border-l">
              <DayColumn
                day={selectedDate}
                hours={hours}
                singleDayAppointments={singleDayAppointments}
                earliestEventHour={earliestEventHour}
                latestEventHour={latestEventHour}
              />
              <CalendarTimeline
                firstVisibleHour={earliestEventHour}
                lastVisibleHour={latestEventHour}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="max-md:hidden w-64 divide-y border-l md:block">
        <MiniCalendar />

        <div className="flex-1 space-y-3">
          {currentAppointments.length > 0 ? (
            <div className="flex items-start gap-2 px-4 pt-4">
              <span className="relative mt-[5px] flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-75" />
                <span className="relative inline-flex size-2.5 rounded-full bg-success" />
              </span>
              <p className="text-sm font-semibold text-foreground">Acum în cabinet</p>
            </div>
          ) : (
            <p className="p-4 text-center text-sm italic text-muted-foreground">
              Nicio consultație în desfășurare
            </p>
          )}

          {currentAppointments.length > 0 && (
            <div className="max-h-[422px] overflow-y-auto px-4">
              <div className="space-y-6 pb-4">
                {currentAppointments.map((a) => (
                  <div key={a.id} className="space-y-1.5">
                    <p className="line-clamp-2 text-sm font-semibold">
                      {a.patientName}
                    </p>
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <UserRound className="size-3.5" />
                      <span className="text-sm">{a.physician.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <CalendarDays className="size-3.5" />
                      <span className="text-sm">{a.visitTypeName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <Clock className="size-3.5" />
                      <span className="font-mono text-sm">
                        {format(parseISO(a.startsAt), "HH:mm")} –{" "}
                        {format(parseISO(a.endsAt), "HH:mm")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
