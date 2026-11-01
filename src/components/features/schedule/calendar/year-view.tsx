"use client";

import * as React from "react";
import { format, isSameDay, parseISO } from "date-fns";
import { ro } from "date-fns/locale";

import { isAppToday } from "@/lib/datetime";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";
import { useCalendar } from "./context";
import { EventBullet } from "./month-view";
import { STATUS_COLOR, type CalendarAppointment } from "./types";

// Year view (big-calendar port): 12 mini-months, status-colored dots per
// day, click a day → day view, click a month title → month view.

const WEEK_DAYS_RO = ["L", "M", "M", "J", "V", "S", "D"];
const MAX_INDICATORS = 3;

function YearDayCell({
  day,
  date,
  appointments,
  onOpenDay,
}: {
  day: number;
  date: Date;
  appointments: CalendarAppointment[];
  onOpenDay: (date: Date) => void;
}) {
  return (
    <Hint
      text={
        (appointments.length === 0
          ? ""
          : `${appointments.length} ${appointments.length === 1 ? "programare" : "programări"} · `) +
        `Vedeți ${format(date, "d MMMM", { locale: ro })}, pe ore`
      }
    >
      <button
        type="button"
        onClick={() => onOpenDay(date)}
        aria-label={format(date, "d MMMM yyyy", { locale: ro })}
        className="flex h-11 flex-1 flex-col items-center justify-start gap-0.5 pt-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <div
          className={cn(
            "flex size-6 items-center justify-center rounded-full text-xs font-medium",
            isAppToday(date) && "bg-primary font-semibold text-primary-foreground",
          )}
        >
          {day}
        </div>

        {appointments.length > 0 && (
          <div className="mt-0.5 flex gap-0.5">
            {appointments.length <= MAX_INDICATORS ? (
              appointments.map((a) => (
                <EventBullet
                  key={a.id}
                  color={STATUS_COLOR[a.status]}
                  className="size-1.5"
                />
              ))
            ) : (
              <>
                <EventBullet
                  color={STATUS_COLOR[appointments[0].status]}
                  className="size-1.5"
                />
                <span className="text-[7px] text-muted-foreground">
                  +{appointments.length - 1}
                </span>
              </>
            )}
          </div>
        )}
      </button>
    </Hint>
  );
}

function YearMonth({
  month,
  appointments,
  onOpenDay,
  onOpenMonth,
}: {
  month: Date;
  appointments: CalendarAppointment[];
  onOpenDay: (date: Date) => void;
  onOpenMonth: (date: Date) => void;
}) {
  const daysInMonth = React.useMemo(() => {
    const total = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    // Monday-first blanks
    const firstDay = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
    return [
      ...(Array(firstDay).fill(null) as null[]),
      ...Array.from({ length: total }, (_, i) => i + 1),
    ];
  }, [month]);

  return (
    <div className="flex flex-col">
      <Hint text={`Vedeți ${format(month, "MMMM", { locale: ro })}, pe zile`}>
        <button
          type="button"
          onClick={() => onOpenMonth(new Date(month.getFullYear(), month.getMonth(), 1))}
          className="w-full border px-3 py-2 text-sm font-semibold capitalize hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          {format(month, "MMMM", { locale: ro })}
        </button>
      </Hint>

      <div className="flex-1 space-y-2 border border-t-0 p-3">
        <div className="grid grid-cols-7 gap-x-0.5 text-center">
          {WEEK_DAYS_RO.map((d, i) => (
            <div key={i} className="text-xs font-medium text-muted-foreground">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-x-0.5 gap-y-2">
          {daysInMonth.map((day, index) => {
            if (day === null) return <div key={`blank-${index}`} className="h-10" />;
            const date = new Date(month.getFullYear(), month.getMonth(), day);
            const dayAppointments = appointments.filter(
              (a) =>
                isSameDay(parseISO(a.startsAt), date) ||
                isSameDay(parseISO(a.endsAt), date),
            );
            return (
              <YearDayCell
                key={`day-${day}`}
                day={day}
                date={date}
                appointments={dayAppointments}
                onOpenDay={onOpenDay}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function CalendarYearView({
  allAppointments,
  onOpenDay,
  onOpenMonth,
}: {
  allAppointments: CalendarAppointment[];
  onOpenDay: (date: Date) => void;
  onOpenMonth: (date: Date) => void;
}) {
  const { selectedDate } = useCalendar();

  const months = React.useMemo(() => {
    const yearStart = new Date(selectedDate.getFullYear(), 0, 1);
    return Array.from(
      { length: 12 },
      (_, i) => new Date(yearStart.getFullYear(), i, 1),
    );
  }, [selectedDate]);

  return (
    <div className="p-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {months.map((month) => (
          <YearMonth
            key={month.toString()}
            month={month}
            appointments={allAppointments}
            onOpenDay={onOpenDay}
            onOpenMonth={onOpenMonth}
          />
        ))}
      </div>
    </div>
  );
}
