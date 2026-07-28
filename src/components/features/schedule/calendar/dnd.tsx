"use client";

import * as React from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { format, parseISO } from "date-fns";

import { cn } from "@/lib/utils";
import { useCalendar } from "./context";
import { eventColorKey, eventColorVariants } from "./event-styles";
import { STATUS_COLOR, type CalendarAppointment, type ICalendarCell } from "./types";

// Drag-reschedule (ported from big-calendar's react-dnd layer onto @dnd-kit,
// which the repo already uses). Two drop-target kinds, exactly like the
// original: a month-view day cell (keeps the time, changes the day) and a
// week/day-view 15-minute block (sets day + time). The 8px activation
// distance keeps plain clicks flowing to the details dialog.

type DropData =
  | { type: "day-cell"; dateIso: string }
  | { type: "time-block"; dateIso: string; hour: number; minute: number };

type ActiveDrag = {
  appointment: CalendarAppointment;
  width: number;
  height: number;
};

export function CalendarDndProvider({ children }: { children: React.ReactNode }) {
  const { moveAppointment, badgeVariant } = useCalendar();
  const [active, setActive] = React.useState<ActiveDrag | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );

  const onDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as
      | { appointment: CalendarAppointment }
      | undefined;
    if (!data) return;
    const rect = event.active.rect.current.initial;
    setActive({
      appointment: data.appointment,
      width: rect?.width ?? 160,
      height: rect?.height ?? 26,
    });
  };

  const onDragEnd = (event: DragEndEvent) => {
    setActive(null);
    const dragged = (
      event.active.data.current as { appointment: CalendarAppointment } | undefined
    )?.appointment;
    const drop = event.over?.data.current as DropData | undefined;
    if (!dragged || !drop) return;

    const newStart = new Date(drop.dateIso);
    if (drop.type === "day-cell") {
      const oldStart = parseISO(dragged.startsAt);
      newStart.setHours(
        oldStart.getHours(),
        oldStart.getMinutes(),
        oldStart.getSeconds(),
        oldStart.getMilliseconds(),
      );
    } else {
      newStart.setHours(drop.hour, drop.minute, 0, 0);
    }
    moveAppointment(dragged, newStart);
  };

  return (
    <DndContext
      // Stable id: dnd-kit otherwise numbers its aria elements from a module
      // counter, which drifts between server and client render (dev double
      // mounting) and produces aria-describedby hydration mismatches.
      id="calendar-dnd"
      sensors={sensors}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActive(null)}
    >
      {children}

      {/* Drag preview (big-calendar's CustomDragLayer): a compact copy of
          the block follows the pointer. */}
      <DragOverlay dropAnimation={null}>
        {active && (
          <div
            className={cn(
              "pointer-events-none flex items-center gap-1.5 truncate border px-2 text-xs font-semibold opacity-90",
              eventColorVariants({
                color: eventColorKey(
                  STATUS_COLOR[active.appointment.status],
                  badgeVariant,
                ),
              }),
            )}
            style={{ width: active.width, height: Math.max(active.height, 24) }}
          >
            <span className="truncate">{active.appointment.patientName}</span>
            <span className="ml-auto shrink-0 font-normal">
              {format(parseISO(active.appointment.startsAt), "HH:mm")}
            </span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

export function DraggableAppointment({
  appointment,
  children,
}: {
  appointment: CalendarAppointment;
  children: React.ReactNode;
}) {
  // A finished (or no-show) consultation is history — not draggable; the
  // server refuses regardless.
  const frozen =
    appointment.status === "completed" || appointment.status === "no_show";
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `appointment-${appointment.id}`,
    data: { appointment },
    disabled: frozen,
  });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={cn(isDragging && "opacity-40")}
    >
      {children}
    </div>
  );
}

export function DroppableDayCell({
  cell,
  children,
}: {
  cell: ICalendarCell;
  children: React.ReactNode;
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `day-${cell.date.toISOString()}`,
    data: {
      type: "day-cell",
      dateIso: cell.date.toISOString(),
    } satisfies DropData,
  });

  return (
    <div ref={setNodeRef} className={cn(isOver && "bg-accent/70")}>
      {children}
    </div>
  );
}

export function DroppableTimeBlock({
  date,
  hour,
  minute,
  children,
}: {
  date: Date;
  hour: number;
  minute: number;
  children: React.ReactNode;
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: `block-${date.toDateString()}-${hour}-${minute}`,
    data: {
      type: "time-block",
      dateIso: date.toISOString(),
      hour,
      minute,
    } satisfies DropData,
  });

  return (
    <div ref={setNodeRef} className={cn("h-[24px]", isOver && "bg-accent/70")}>
      {children}
    </div>
  );
}
