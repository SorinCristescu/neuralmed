import { CalendarContainer } from "@/components/features/schedule/calendar/container";
import { CalendarProvider } from "@/components/features/schedule/calendar/context";
import { dateFromDay, dayParam, rangeForView } from "@/components/features/schedule/calendar/helpers";
import type { TCalendarView } from "@/components/features/schedule/calendar/types";
import { listCalendarDataForContext } from "@/features/schedule/server/appointments";
import { canSchedule } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { appNow, fromAppTime } from "@/lib/datetime";

export const metadata = { title: "Programări" };

// Staff calendar (TASK-048, US-011) on the big-calendar architecture
// (github.com/lramos33/big-calendar, adapted to the NeuralMed DS): five views
// (zi/săptămână/lună/an/agendă), physician filter, drag-reschedule with a
// DB-guarded conflict toast, quick-book from any 15-minute block, channel
// provenance icons. The initial fetch covers the current month grid so
// day/week/month/agenda all render without a client refetch; year (or
// navigating away) refetches on demand.

const VALID_VIEWS = ["day", "week", "month", "year", "agenda"] as const;

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string; appointment?: string }>;
}) {
  const { view: rawView, date: rawDate, appointment } = await searchParams;
  // ?date=YYYY-MM-DD&appointment=<id> opens that day with that appointment's
  // dialog (the assistant's navigation, links in notifications). An id that
  // is not in the calendar simply opens nothing: the RLS-scoped fetch below
  // decides what exists.
  const day = dayParam(rawDate);
  const view = (VALID_VIEWS as readonly string[]).includes(rawView ?? "")
    ? (rawView as TCalendarView)
    : "week";

  const ctx = await getPracticeContext();

  // The calendar is a clinical surface: physicians and assistants work it,
  // admins have none (mirrors the patients page and the layout's `schedule`
  // Calendar access = physicians, assistants and receptionists (canSchedule);
  // a pure admin has no clinical function and no reason to see the calendar.
  if (!canSchedule(ctx)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Rolul de administrator nu are acces la calendarul programărilor.
        </p>
      </main>
    );
  }

  // The calendar's grid is Romania wall time (lib/datetime): today and the
  // range bounds are computed as Bucharest clock time, then sent to the query
  // as the instants they are, whatever time zone this server runs in.
  const wallRange = rangeForView(view === "year" ? "year" : "month", day ? dateFromDay(day) : appNow());
  const initialRange = { from: fromAppTime(wallRange.from), to: fromAppTime(wallRange.to) };
  const result = await listCalendarDataForContext(ctx, initialRange);

  if (!result.ok) {
    return (
      <main className="flex flex-1 flex-col overflow-y-auto p-8">
        <section className="max-w-xl border border-warning bg-warning/10 p-6">
          <p className="font-mono text-xs uppercase tracking-[0.04em] text-warning">
            Calendarul nu a putut fi încărcat
          </p>
          <p className="mt-2 text-sm text-foreground">{result.error.message}</p>
        </section>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-1 flex-col gap-4 p-4 lg:p-6">
        <CalendarProvider
          physicians={result.physicians}
          visitTypes={result.visitTypes}
          initialAppointments={result.appointments}
          initialCancelled={result.cancelled}
          initialRange={{
            from: initialRange.from.toISOString(),
            to: initialRange.to.toISOString(),
          }}
          initialDate={day}
          focusAppointmentId={appointment ?? null}
        >
          <CalendarContainer initialView={view} />
        </CalendarProvider>
      </div>
    </main>
  );
}
