"use client";

import * as React from "react";
import { cva } from "class-variance-authority";
import { endOfDay, format, isSameDay, parseISO, startOfDay } from "date-fns";
import { ro } from "date-fns/locale";

import { isAppToday } from "@/lib/datetime";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";
import { useCalendar } from "./context";
import { DraggableAppointment, DroppableDayCell } from "./dnd";
import { AppointmentDetailsDialog } from "./dialogs";
import { ChannelIcon, EventDot, eventColorKey, eventColorVariants, VideoMark } from "./event-styles";
import { appointmentCardHint, confirmationAlertClass } from "./helpers";
import { useConfirmationAlert } from "./use-now";
import {
  calculateMonthEventPositions,
  getCalendarCells,
  getMonthCellAppointments,
} from "./helpers";
import {
  STATUS_COLOR,
  type CalendarAppointment,
  type ICalendarCell,
  type TEventColor,
} from "./types";

// Month view (big-calendar port): 3 badge rows per cell + "+n" overflow,
// Monday-first, RO weekday initials, drag to another day keeps the time.

const WEEK_DAYS_RO = ["Lun", "Mar", "Mie", "Joi", "Vin", "Sâm", "Dum"];
const MAX_VISIBLE = 3;

const bulletClasses = cva("size-2 rounded-full", {
  variants: {
    color: {
      indigo: "bg-primary",
      teal: "bg-success",
      amber: "bg-warning",
      gray: "bg-muted-foreground",
      red: "bg-destructive",
    },
  },
  defaultVariants: { color: "indigo" },
});

export function EventBullet({
  color,
  className,
}: {
  color: TEventColor;
  className?: string;
}) {
  return <div className={cn(bulletClasses({ color }), className)} />;
}

const multiDayPositionClasses = {
  first: "relative z-10 mr-0 w-[calc(100%_-_3px)] border-r-0",
  middle: "relative z-10 mx-0 w-[calc(100%_+_1px)] border-x-0",
  last: "ml-0 border-l-0",
  none: "",
} as const;

export function AppointmentBadge({
  appointment,
  cellDate,
  currentDay,
  totalDays,
  className,
  position: propPosition,
}: {
  appointment: CalendarAppointment;
  cellDate: Date;
  currentDay?: number;
  totalDays?: number;
  className?: string;
  position?: keyof typeof multiDayPositionClasses;
}) {
  const { badgeVariant } = useCalendar();
  const alert = useConfirmationAlert(appointment);

  const itemStart = startOfDay(parseISO(appointment.startsAt));
  const itemEnd = endOfDay(parseISO(appointment.endsAt));
  if (cellDate < itemStart || cellDate > itemEnd) return null;

  let position: keyof typeof multiDayPositionClasses;
  if (propPosition) position = propPosition;
  else if (currentDay && totalDays) position = "none";
  else if (isSameDay(itemStart, itemEnd)) position = "none";
  else if (isSameDay(cellDate, itemStart)) position = "first";
  else if (isSameDay(cellDate, itemEnd)) position = "last";
  else position = "middle";

  const renderText = ["first", "none"].includes(position);
  const color = eventColorKey(STATUS_COLOR[appointment.status], badgeVariant);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (e.currentTarget instanceof HTMLElement) e.currentTarget.click();
    }
  };

  return (
    <DraggableAppointment appointment={appointment}>
      <AppointmentDetailsDialog appointment={appointment}>
        <Hint text={appointmentCardHint(appointment, alert, "day")}>
          <div
            role="button"
            tabIndex={0}
            onKeyDown={onKeyDown}
            className={cn(
              "mx-1 flex h-6.5 select-none items-center justify-between gap-1.5 truncate whitespace-nowrap border px-2 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              eventColorVariants({ color }),
              confirmationAlertClass(alert),
              multiDayPositionClasses[position],
              className,
            )}
          >
            <div className="flex items-center gap-1.5 truncate">
              {!["middle", "last"].includes(position) &&
                ["mixed", "dot"].includes(badgeVariant) && (
                  <EventDot className="event-dot shrink-0" />
                )}
              {renderText && (
                <p className="flex-1 truncate font-semibold">
                  {currentDay && (
                    <span className="text-xs">
                      Ziua {currentDay}/{totalDays} •{" "}
                    </span>
                  )}
                  {appointment.patientName}
                </p>
              )}
            </div>

            {renderText && (
              <span className="flex shrink-0 items-center gap-1">
                <VideoMark modality={appointment.modality} className="size-3 text-primary" />
                <ChannelIcon channel={appointment.channel} className="size-3" />
                {format(parseISO(appointment.startsAt), "HH:mm")}
              </span>
            )}
          </div>
        </Hint>
      </AppointmentDetailsDialog>
    </DraggableAppointment>
  );
}

function DayCell({
  cell,
  appointments,
  positions,
  onOpenDay,
}: {
  cell: ICalendarCell;
  appointments: CalendarAppointment[];
  positions: Record<string, number>;
  onOpenDay: (date: Date) => void;
}) {
  const { day, currentMonth, date } = cell;

  const cellAppointments = React.useMemo(
    () => getMonthCellAppointments(date, appointments, positions),
    [date, appointments, positions],
  );
  const isMonday = date.getDay() === 1;

  return (
    <DroppableDayCell cell={cell}>
      <div
        className={cn(
          "flex h-full flex-col gap-1 border-l border-t py-1.5 lg:pb-2 lg:pt-1",
          isMonday && "border-l-0",
        )}
      >
        <Hint text={`Vedeți ${format(date, "d MMMM", { locale: ro })}, pe ore`} align="start">
          <button
            onClick={() => onOpenDay(date)}
            aria-label={`Deschide ziua ${format(date, "d MMMM", { locale: ro })}`}
            className={cn(
              "flex size-6 translate-x-1 items-center justify-center rounded-full text-xs font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring lg:px-2",
              !currentMonth && "opacity-20",
              isAppToday(date) &&
                "bg-primary font-bold text-primary-foreground hover:bg-primary",
            )}
          >
            {day}
          </button>
        </Hint>

        <div
          className={cn(
            "flex h-6 gap-1 px-2 lg:h-[94px] lg:flex-col lg:gap-2 lg:px-0",
            !currentMonth && "opacity-50",
          )}
        >
          {[0, 1, 2].map((position) => {
            const appointment = cellAppointments.find(
              (a) => a.position === position,
            );
            const key = appointment
              ? `appointment-${appointment.id}-${position}`
              : `empty-${position}`;

            return (
              <div key={key} className="lg:flex-1">
                {appointment && (
                  <>
                    <EventBullet
                      className="lg:hidden"
                      color={STATUS_COLOR[appointment.status]}
                    />
                    <AppointmentBadge
                      className="max-lg:hidden lg:flex"
                      appointment={appointment}
                      cellDate={startOfDay(date)}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>

        {cellAppointments.length > MAX_VISIBLE && (
          <p
            className={cn(
              "h-4.5 px-1.5 text-xs font-semibold text-muted-foreground",
              !currentMonth && "opacity-50",
            )}
          >
            <span className="sm:hidden">
              +{cellAppointments.length - MAX_VISIBLE}
            </span>
            <span className="max-sm:hidden sm:inline">
              încă {cellAppointments.length - MAX_VISIBLE}...
            </span>
          </p>
        )}
      </div>
    </DroppableDayCell>
  );
}

export function CalendarMonthView({
  singleDayAppointments,
  multiDayAppointments,
  onOpenDay,
}: {
  singleDayAppointments: CalendarAppointment[];
  multiDayAppointments: CalendarAppointment[];
  onOpenDay: (date: Date) => void;
}) {
  const { selectedDate } = useCalendar();

  const allAppointments = [...multiDayAppointments, ...singleDayAppointments];
  const cells = React.useMemo(() => getCalendarCells(selectedDate), [selectedDate]);
  const positions = React.useMemo(
    () =>
      calculateMonthEventPositions(
        multiDayAppointments,
        singleDayAppointments,
        selectedDate,
      ),
    [multiDayAppointments, singleDayAppointments, selectedDate],
  );

  return (
    <div>
      <div className="grid grid-cols-7 divide-x">
        {WEEK_DAYS_RO.map((day) => (
          <div key={day} className="flex items-center justify-center py-2">
            <span className="text-xs font-medium text-muted-foreground">
              {day}
            </span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 overflow-hidden">
        {cells.map((cell) => (
          <DayCell
            key={cell.date.toISOString()}
            cell={cell}
            appointments={allAppointments}
            positions={positions}
            onOpenDay={onOpenDay}
          />
        ))}
      </div>
    </div>
  );
}
