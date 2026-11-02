"use client";

import * as React from "react";
import { parseISO } from "date-fns";

import {
  getCalendarData,
  rescheduleAppointment,
} from "@/features/schedule/server/actions";
import { notify } from "@/lib/toast";
import { searchWithParam } from "@/lib/url-tab";
import { appNow, formatAppTime, toAppWallIso, wallIsoOf } from "@/lib/datetime";
import { dateFromDay, rangeForView } from "./helpers";
import type {
  CalendarAppointment,
  CalendarPhysician,
  CalendarVisitType,
  CancelledAppointment,
  TBadgeVariant,
  TCalendarView,
  TVisibleHours,
  TWorkingHours,
} from "./types";

// Calendar state (ported from big-calendar's CalendarProvider, wired to real
// data): appointments live in client state for instant view/date navigation,
// refetched whenever navigation leaves the already-fetched range and after
// every mutation. Reschedules are optimistic with rollback — the DB exclusion
// constraint is the truth, a CONFLICT rolls the block back and proposes the
// physician's next free slots (TASK-048 conflict toast).

const DEFAULT_WORKING_HOURS: TWorkingHours = {
  0: { from: 0, to: 0 }, // Sunday
  1: { from: 8, to: 18 },
  2: { from: 8, to: 18 },
  3: { from: 8, to: 18 },
  4: { from: 8, to: 18 },
  5: { from: 8, to: 18 },
  6: { from: 9, to: 13 }, // Saturday
};
const DEFAULT_VISIBLE_HOURS: TVisibleHours = { from: 7, to: 19 };
const PREFS_KEY = "nm-calendar-prefs";
// Stay safely below the server's 400-day fetch cap when widening the range.
const MAX_FETCH_DAYS = 396;

type CalendarPrefs = {
  badgeVariant: TBadgeVariant;
  workingHours: TWorkingHours;
  visibleHours: TVisibleHours;
};

const DEFAULT_PREFS: CalendarPrefs = {
  badgeVariant: "colored",
  workingHours: DEFAULT_WORKING_HOURS,
  visibleHours: DEFAULT_VISIBLE_HOURS,
};

// Device-local display prefs behind useSyncExternalStore: the server
// snapshot renders the defaults (hydration-safe), the client snapshot reads
// localStorage, and setters write through + notify. No setState-in-effect.
const prefsListeners = new Set<() => void>();
let prefsCache: { raw: string | null; parsed: CalendarPrefs } | null = null;

function readPrefs(): CalendarPrefs {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(PREFS_KEY);
  } catch {
    raw = null;
  }
  if (prefsCache && prefsCache.raw === raw) return prefsCache.parsed;
  let parsed = DEFAULT_PREFS;
  if (raw) {
    try {
      parsed = { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<CalendarPrefs>) };
    } catch {
      parsed = DEFAULT_PREFS;
    }
  }
  prefsCache = { raw, parsed };
  return parsed;
}

function writePrefs(update: Partial<CalendarPrefs>) {
  const next = { ...readPrefs(), ...update };
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // storage full/blocked — prefs just don't persist; still update in-memory
    prefsCache = { raw: prefsCache?.raw ?? null, parsed: next };
  }
  prefsListeners.forEach((l) => l());
}

function subscribePrefs(listener: () => void) {
  prefsListeners.add(listener);
  return () => prefsListeners.delete(listener);
}

function usePrefs(): [CalendarPrefs, (update: Partial<CalendarPrefs>) => void] {
  const prefs = React.useSyncExternalStore(
    subscribePrefs,
    readPrefs,
    () => DEFAULT_PREFS,
  );
  return [prefs, writePrefs];
}

interface ICalendarContext {
  selectedDate: Date;
  setSelectedDate: (date: Date | undefined) => void;
  selectedPhysicianId: string | "all";
  setSelectedPhysicianId: (id: string | "all") => void;
  /** Programări › the «Video» filter (#252, Q-D2). */
  modalityFilter: "all" | "office" | "video";
  setModalityFilter: (m: "all" | "office" | "video") => void;
  badgeVariant: TBadgeVariant;
  setBadgeVariant: (v: TBadgeVariant) => void;
  workingHours: TWorkingHours;
  setWorkingHours: React.Dispatch<React.SetStateAction<TWorkingHours>>;
  visibleHours: TVisibleHours;
  setVisibleHours: React.Dispatch<React.SetStateAction<TVisibleHours>>;
  physicians: CalendarPhysician[];
  visitTypes: CalendarVisitType[];
  appointments: CalendarAppointment[];
  /** Cancelled appointments in the fetched range — for the header counts only. */
  cancelled: CancelledAppointment[];
  loading: boolean;
  // Widen/refetch when (view, date) navigation leaves the fetched range.
  ensureRange: (view: TCalendarView, date: Date) => void;
  // Re-pull the current range (after book/cancel/reschedule).
  refresh: () => Promise<void>;
  // Optimistic drag-reschedule with rollback + conflict toast.
  moveAppointment: (appointment: CalendarAppointment, newStart: Date) => void;
  /** The appointment a link opened (?appointment=), until its dialog closes. */
  focusedAppointmentId: string | null;
  clearFocus: () => void;
}

const CalendarContext = React.createContext<ICalendarContext | null>(null);

// The calendar holds Romania wall time (lib/datetime): appointments become
// wall time as they arrive from the server, and every start the calendar
// sends back is a wall string the server reads as Europe/Bucharest.
function toWall<T extends { startsAt: string; endsAt?: string }>(a: T): T {
  return {
    ...a,
    startsAt: toAppWallIso(a.startsAt),
    ...(a.endsAt ? { endsAt: toAppWallIso(a.endsAt) } : {}),
  };
}

export function CalendarProvider({
  children,
  physicians,
  visitTypes,
  initialAppointments,
  initialCancelled = [],
  initialRange,
  initialDate = null,
  focusAppointmentId = null,
}: {
  children: React.ReactNode;
  physicians: CalendarPhysician[];
  visitTypes: CalendarVisitType[];
  initialAppointments: CalendarAppointment[];
  initialCancelled?: CancelledAppointment[];
  initialRange: { from: string; to: string };
  /** ?date= (a dayParam day): the day the calendar opens on. */
  initialDate?: string | null;
  /** ?appointment=: the appointment whose dialog opens. */
  focusAppointmentId?: string | null;
}) {
  const [selectedDate, setSelectedDateState] = React.useState(() =>
    initialDate ? dateFromDay(initialDate) : appNow(),
  );
  // A link that opens one appointment (the assistant's navigation). A new
  // link while the calendar is already open moves it there too; the dialog
  // clears the focus when it closes.
  const [focusedAppointmentId, setFocusedAppointmentId] = React.useState(focusAppointmentId ?? null);
  const [linked, setLinked] = React.useState({ day: initialDate ?? null, id: focusAppointmentId ?? null });
  if (focusAppointmentId && (linked.id !== focusAppointmentId || linked.day !== (initialDate ?? null))) {
    setLinked({ day: initialDate ?? null, id: focusAppointmentId });
    setFocusedAppointmentId(focusAppointmentId);
    if (initialDate) setSelectedDateState(dateFromDay(initialDate));
  }
  const clearFocus = React.useCallback(() => {
    setFocusedAppointmentId(null);
    const search = searchWithParam(window.location.search, "appointment", "", "");
    window.history.replaceState(null, "", `${window.location.pathname}${search}`);
  }, []);
  const [selectedPhysicianId, setSelectedPhysicianId] = React.useState<
    string | "all"
  >("all");
  const [modalityFilter, setModalityFilter] = React.useState<"all" | "office" | "video">("all");
  const [appointments, setAppointments] =
    React.useState<CalendarAppointment[]>(() => initialAppointments.map(toWall));
  const [cancelled, setCancelled] =
    React.useState<CancelledAppointment[]>(() => initialCancelled.map(toWall));
  const [loading, setLoading] = React.useState(false);

  const [prefs, updatePrefs] = usePrefs();
  const { badgeVariant, workingHours, visibleHours } = prefs;

  const setBadgeVariant = React.useCallback(
    (v: TBadgeVariant) => updatePrefs({ badgeVariant: v }),
    [updatePrefs],
  );
  const setWorkingHours = React.useCallback<
    React.Dispatch<React.SetStateAction<TWorkingHours>>
  >(
    (action) =>
      updatePrefs({
        workingHours:
          typeof action === "function" ? action(readPrefs().workingHours) : action,
      }),
    [updatePrefs],
  );
  const setVisibleHours = React.useCallback<
    React.Dispatch<React.SetStateAction<TVisibleHours>>
  >(
    (action) =>
      updatePrefs({
        visibleHours:
          typeof action === "function" ? action(readPrefs().visibleHours) : action,
      }),
    [updatePrefs],
  );

  // The fetched window. Widened, never shrunk, so hopping between views
  // stays instant once a range is loaded.
  const fetchedRange = React.useRef({
    from: parseISO(toAppWallIso(initialRange.from)),
    to: parseISO(toAppWallIso(initialRange.to)),
  });
  const fetchSeq = React.useRef(0);

  const fetchRange = React.useCallback(async (from: Date, to: Date) => {
    const seq = ++fetchSeq.current;
    setLoading(true);
    try {
      const result = await getCalendarData({
        from: wallIsoOf(from),
        to: wallIsoOf(to),
      });
      if (seq !== fetchSeq.current) return; // stale response — a newer fetch won
      if (result.ok) {
        fetchedRange.current = { from, to };
        setAppointments(result.appointments.map(toWall));
        setCancelled(result.cancelled.map(toWall));
      } else {
        notify.error(result.error.message);
      }
    } catch {
      if (seq === fetchSeq.current) {
        notify.error("Programările nu au putut fi încărcate.");
      }
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  }, []);

  const ensureRange = React.useCallback(
    (view: TCalendarView, date: Date) => {
      const needed = rangeForView(view, date);
      const have = fetchedRange.current;
      if (needed.from >= have.from && needed.to <= have.to) return;
      // Fetch the union so flipping back stays covered — but never past the
      // server's window cap (listCalendarDataForContext rejects > 400 days).
      // A single view's own range is always well under the cap; when the union
      // would blow it, fetch just the needed range so navigation always
      // succeeds (we lose only the cross-range cache, never correctness).
      const unionFrom = needed.from < have.from ? needed.from : have.from;
      const unionTo = needed.to > have.to ? needed.to : have.to;
      const unionDays =
        (unionTo.getTime() - unionFrom.getTime()) / 86_400_000;
      if (unionDays > MAX_FETCH_DAYS) {
        void fetchRange(needed.from, needed.to);
      } else {
        void fetchRange(unionFrom, unionTo);
      }
    },
    [fetchRange],
  );

  const refresh = React.useCallback(async () => {
    const { from, to } = fetchedRange.current;
    await fetchRange(from, to);
  }, [fetchRange]);

  const moveAppointment = React.useCallback(
    (appointment: CalendarAppointment, newStart: Date) => {
      const durationMs =
        parseISO(appointment.endsAt).getTime() -
        parseISO(appointment.startsAt).getTime();
      const optimistic: CalendarAppointment = {
        ...appointment,
        startsAt: wallIsoOf(newStart),
        endsAt: wallIsoOf(new Date(newStart.getTime() + durationMs)),
      };
      if (optimistic.startsAt === appointment.startsAt) return;

      setAppointments((prev) =>
        prev.map((a) => (a.id === appointment.id ? optimistic : a)),
      );

      // Undo our optimistic move ONLY if the row still holds exactly that
      // value — if a background refresh replaced it with a fresher version
      // while the request was in flight, keep the fresher one.
      const rollback = () =>
        setAppointments((prev) =>
          prev.map((a) =>
            a.id === appointment.id &&
            a.startsAt === optimistic.startsAt &&
            a.endsAt === optimistic.endsAt
              ? appointment
              : a,
          ),
        );

      void rescheduleAppointment({
        appointmentId: appointment.id,
        startsAt: optimistic.startsAt,
      }).then(
        (result) => {
          if (result.ok) {
            void refresh();
            return;
          }
          // Roll back and explain; propose the physician's next free slots.
          rollback();
          const alternatives =
            "alternatives" in result.error ? result.error.alternatives : undefined;
          const suggestion = alternatives?.length
            ? ` Libere: ${alternatives
                .map((s) => formatAppTime(s.startsAt, "d MMM, HH:mm"))
                .join(", ")}`
            : "";
          notify.error(`${result.error.message}${suggestion}`);
        },
        () => {
          rollback();
          notify.error("Mutarea programării a eșuat — verificați conexiunea.");
        },
      );
    },
    [refresh],
  );

  const setSelectedDate = React.useCallback((date: Date | undefined) => {
    if (!date) return;
    setSelectedDateState(date);
  }, []);

  return (
    <CalendarContext.Provider
      value={{
        selectedDate,
        setSelectedDate,
        selectedPhysicianId,
        setSelectedPhysicianId,
        modalityFilter,
        setModalityFilter,
        badgeVariant,
        setBadgeVariant,
        workingHours,
        setWorkingHours,
        visibleHours,
        setVisibleHours,
        physicians,
        visitTypes,
        appointments,
        cancelled,
        loading,
        ensureRange,
        refresh,
        moveAppointment,
        focusedAppointmentId,
        clearFocus,
      }}
    >
      {children}
    </CalendarContext.Provider>
  );
}

export function useCalendar(): ICalendarContext {
  const context = React.useContext(CalendarContext);
  if (!context) {
    throw new Error("useCalendar must be used within a CalendarProvider.");
  }
  return context;
}
