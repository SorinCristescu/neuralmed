"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  endOfMonth,
  endOfWeek,
  isSameDay,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";

import { useCalendar } from "./context";
import { CalendarDndProvider } from "./dnd";
import { CalendarHeader } from "./header";
import { WEEK_OPTS } from "./helpers";
import { CalendarAgendaView } from "./agenda-view";
import { CalendarDayView, CalendarWeekView } from "./week-day-view";
import { CalendarMonthView } from "./month-view";
import { CalendarYearView } from "./year-view";
import type { CalendarAppointment, TCalendarView } from "./types";

// ClientContainer (big-calendar port): filters the fetched appointments for
// the active (view, date, physician) and renders the matching view. View
// switching is state on ONE page (?view= keeps it linkable) instead of the
// original's five routes; navigation triggers a range refetch only when it
// leaves the already-fetched window.

const VALID_VIEWS: TCalendarView[] = ["day", "week", "month", "year", "agenda"];

export function CalendarContainer({ initialView }: { initialView: TCalendarView }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const {
    selectedDate,
    setSelectedDate,
    selectedPhysicianId,
    modalityFilter,
    appointments,
    ensureRange,
  } = useCalendar();

  const [view, setView] = React.useState<TCalendarView>(
    VALID_VIEWS.includes(initialView) ? initialView : "week",
  );

  const changeView = React.useCallback(
    (next: TCalendarView) => {
      setView(next);
      const params = new URLSearchParams(searchParams.toString());
      params.set("view", next);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [router, pathname, searchParams],
  );

  // Refetch when navigation leaves the fetched window.
  React.useEffect(() => {
    ensureRange(view, selectedDate);
  }, [view, selectedDate, ensureRange]);

  const filtered = React.useMemo(() => {
    return appointments.filter((appointment) => {
      const start = parseISO(appointment.startsAt);
      const end = parseISO(appointment.endsAt);
      const physicianMatch =
        selectedPhysicianId === "all" ||
        appointment.physician.id === selectedPhysicianId;
      if (!physicianMatch) return false;
      if (modalityFilter !== "all" && (appointment.modality ?? "office") !== modalityFilter) return false;

      if (view === "year") {
        const yearStart = new Date(selectedDate.getFullYear(), 0, 1);
        const yearEnd = new Date(
          selectedDate.getFullYear(),
          11,
          31,
          23,
          59,
          59,
          999,
        );
        return start <= yearEnd && end >= yearStart;
      }

      if (view === "month") {
        // The month grid renders the full Monday-first grid, adjacent-month
        // cells included (getCalendarCells), and rangeForView fetched exactly
        // that window — so filter to the SAME grid bounds. Clipping to the
        // strict month would blank out e.g. a Jun 30 appointment shown in the
        // July grid's leading cell.
        const gridStart = startOfWeek(startOfMonth(selectedDate), WEEK_OPTS);
        const gridEnd = endOfWeek(endOfMonth(selectedDate), WEEK_OPTS);
        return start <= gridEnd && end >= gridStart;
      }

      if (view === "agenda") {
        // Agenda self-filters to the calendar month (isSameMonth); strict
        // month bounds keep its empty-state accurate.
        const monthStart = startOfMonth(selectedDate);
        const monthEnd = endOfMonth(selectedDate);
        return start <= monthEnd && end >= monthStart;
      }

      if (view === "week") {
        const weekStart = startOfWeek(selectedDate, WEEK_OPTS);
        const weekEnd = endOfWeek(selectedDate, WEEK_OPTS);
        return start <= weekEnd && end >= weekStart;
      }

      // day
      const dayStart = new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate(),
      );
      const dayEnd = new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate(),
        23,
        59,
        59,
      );
      return start <= dayEnd && end >= dayStart;
    });
  }, [appointments, selectedDate, selectedPhysicianId, modalityFilter, view]);

  const singleDay = React.useMemo(
    () =>
      filtered.filter((a) => isSameDay(parseISO(a.startsAt), parseISO(a.endsAt))),
    [filtered],
  );
  const multiDay = React.useMemo(
    () =>
      filtered.filter((a) => !isSameDay(parseISO(a.startsAt), parseISO(a.endsAt))),
    [filtered],
  );

  // Year view marks only start days (big-calendar convention).
  const startDatesOnly = React.useMemo(
    () => filtered.map((a) => ({ ...a, endsAt: a.startsAt })),
    [filtered],
  );

  const openDay = React.useCallback(
    (date: Date) => {
      setSelectedDate(date);
      changeView("day");
    },
    [setSelectedDate, changeView],
  );
  const openMonth = React.useCallback(
    (date: Date) => {
      setSelectedDate(date);
      changeView("month");
    },
    [setSelectedDate, changeView],
  );

  return (
    <div className="overflow-hidden border bg-background">
      <CalendarHeader
        view={view}
        onViewChange={changeView}
        appointments={filtered}
      />

      <CalendarDndProvider>
        {view === "day" && (
          <CalendarDayView
            singleDayAppointments={singleDay}
            multiDayAppointments={multiDay}
          />
        )}
        {view === "week" && (
          <CalendarWeekView
            singleDayAppointments={singleDay}
            multiDayAppointments={multiDay}
          />
        )}
        {view === "month" && (
          <CalendarMonthView
            singleDayAppointments={singleDay}
            multiDayAppointments={multiDay}
            onOpenDay={openDay}
          />
        )}
        {view === "year" && (
          <CalendarYearView
            allAppointments={startDatesOnly as CalendarAppointment[]}
            onOpenDay={openDay}
            onOpenMonth={openMonth}
          />
        )}
        {view === "agenda" && (
          <CalendarAgendaView
            singleDayAppointments={singleDay}
            multiDayAppointments={multiDay}
          />
        )}
      </CalendarDndProvider>
    </div>
  );
}
