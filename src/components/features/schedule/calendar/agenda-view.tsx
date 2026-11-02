"use client";

import * as React from "react";
import {
  differenceInDays,
  endOfDay,
  format,
  isSameMonth,
  parseISO,
  startOfDay,
} from "date-fns";
import { ro } from "date-fns/locale";
import { CalendarX2, Clock, Stethoscope, UserRound } from "lucide-react";

import { ReadinessBadge } from "@/components/features/onboarding/OutstandingWork";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";
import { useCalendar } from "./context";
import { AppointmentDetailsDialog } from "./dialogs";
import { ChannelIcon, EventDot, eventColorKey, eventColorVariants, VideoMark } from "./event-styles";
import { appointmentCardHint, confirmationAlertClass } from "./helpers";
import { useConfirmationAlert } from "./use-now";
import {
  STATUS_COLOR,
  STATUS_LABEL_RO,
  type CalendarAppointment,
} from "./types";

// Agenda view (big-calendar port): the month's appointments as a day-grouped
// list — the front-desk "citește-mi ziua" view.

function AgendaCard({
  appointment,
  currentDay,
  totalDays,
}: {
  appointment: CalendarAppointment;
  currentDay?: number;
  totalDays?: number;
}) {
  const { badgeVariant } = useCalendar();

  const start = parseISO(appointment.startsAt);
  const end = parseISO(appointment.endsAt);
  const color = eventColorKey(STATUS_COLOR[appointment.status], badgeVariant);
  const alert = useConfirmationAlert(appointment);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (e.currentTarget instanceof HTMLElement) e.currentTarget.click();
    }
  };

  return (
    <AppointmentDetailsDialog appointment={appointment}>
      <Hint text={appointmentCardHint(appointment, alert, null)}>
        <div
          role="button"
          tabIndex={0}
          onKeyDown={onKeyDown}
          className={cn(
            "flex select-none items-center justify-between gap-3 border p-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            eventColorVariants({ color }),
            confirmationAlertClass(alert),
          )}
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              {["mixed", "dot"].includes(badgeVariant) && (
                <EventDot className="event-dot shrink-0" />
              )}
              <p className="font-medium">
                {currentDay && totalDays && (
                  <span className="mr-1 text-xs">
                    Ziua {currentDay}/{totalDays} •{" "}
                  </span>
                )}
                {appointment.patientName}
              </p>
            </div>

            <div className="flex items-center gap-1">
              <UserRound className="size-3 shrink-0" />
              <p className="text-xs">{appointment.physician.name}</p>
            </div>

            <div className="flex items-center gap-1">
              <Clock className="size-3 shrink-0" />
              <p className="font-mono text-xs">
                {format(start, "HH:mm")} – {format(end, "HH:mm")}
              </p>
            </div>

            <div className="flex items-center gap-1">
              <Stethoscope className="size-3 shrink-0" />
              <p className="text-xs">{appointment.visitTypeName}</p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1">
            <VideoMark modality={appointment.modality} className="size-4 text-primary" />
            <ChannelIcon channel={appointment.channel} className="size-4" />
            <span className="font-mono text-[10px] uppercase tracking-[0.04em]">
              {STATUS_LABEL_RO[appointment.status]}
            </span>
            {/* The forms' state (#106); nothing while it is unknown. */}
            {appointment.forms && <ReadinessBadge row={appointment.forms} className="text-[10px]" />}
          </div>
        </div>
      </Hint>
    </AppointmentDetailsDialog>
  );
}

function AgendaDayGroup({
  date,
  appointments,
  multiDayAppointments,
}: {
  date: Date;
  appointments: CalendarAppointment[];
  multiDayAppointments: CalendarAppointment[];
}) {
  const sorted = [...appointments].sort(
    (a, b) => parseISO(a.startsAt).getTime() - parseISO(b.startsAt).getTime(),
  );

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex items-center gap-4 bg-background py-2">
        <p className="text-sm font-semibold capitalize">
          {format(date, "EEEE, d MMMM yyyy", { locale: ro })}
        </p>
      </div>

      <div className="space-y-2">
        {multiDayAppointments.map((a) => {
          const start = startOfDay(parseISO(a.startsAt));
          const end = startOfDay(parseISO(a.endsAt));
          const totalDays = differenceInDays(end, start) + 1;
          const currentDay = differenceInDays(startOfDay(date), start) + 1;
          return (
            <AgendaCard
              key={a.id}
              appointment={a}
              currentDay={currentDay}
              totalDays={totalDays}
            />
          );
        })}
        {sorted.map((a) => (
          <AgendaCard key={a.id} appointment={a} />
        ))}
      </div>
    </div>
  );
}

export function CalendarAgendaView({
  singleDayAppointments,
  multiDayAppointments,
}: {
  singleDayAppointments: CalendarAppointment[];
  multiDayAppointments: CalendarAppointment[];
}) {
  const { selectedDate } = useCalendar();

  const byDay = React.useMemo(() => {
    const allDates = new Map<
      string,
      {
        date: Date;
        appointments: CalendarAppointment[];
        multiDay: CalendarAppointment[];
      }
    >();

    for (const a of singleDayAppointments) {
      const date = parseISO(a.startsAt);
      if (!isSameMonth(date, selectedDate)) continue;
      const key = format(date, "yyyy-MM-dd");
      if (!allDates.has(key)) {
        allDates.set(key, { date: startOfDay(date), appointments: [], multiDay: [] });
      }
      allDates.get(key)?.appointments.push(a);
    }

    for (const a of multiDayAppointments) {
      let current = startOfDay(parseISO(a.startsAt));
      const last = endOfDay(parseISO(a.endsAt));
      while (current <= last) {
        if (isSameMonth(current, selectedDate)) {
          const key = format(current, "yyyy-MM-dd");
          if (!allDates.has(key)) {
            allDates.set(key, { date: new Date(current), appointments: [], multiDay: [] });
          }
          allDates.get(key)?.multiDay.push(a);
        }
        current = new Date(current.setDate(current.getDate() + 1));
      }
    }

    return Array.from(allDates.values()).sort(
      (a, b) => a.date.getTime() - b.date.getTime(),
    );
  }, [singleDayAppointments, multiDayAppointments, selectedDate]);

  const hasAny = singleDayAppointments.length > 0 || multiDayAppointments.length > 0;

  return (
    <div className="h-[800px] overflow-y-auto">
      <div className="space-y-6 p-4">
        {byDay.map((group) => (
          <AgendaDayGroup
            key={format(group.date, "yyyy-MM-dd")}
            date={group.date}
            appointments={group.appointments}
            multiDayAppointments={group.multiDay}
          />
        ))}

        {!hasAny && (
          <div className="flex flex-col items-center justify-center gap-2 py-20 text-muted-foreground">
            <CalendarX2 className="size-10" />
            <p className="text-sm md:text-base">
              Nicio programare în luna selectată
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
