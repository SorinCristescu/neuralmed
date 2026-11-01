import { ReadinessBadge } from "@/components/features/onboarding/OutstandingWork";
import { ReadinessDialog } from "@/components/features/onboarding/ReadinessDialog";
import { NMButton } from "@/components/nm/button";
import type { ReadinessRow } from "@/features/onboarding/server/assign";
import type { CalendarAppointment } from "@/features/schedule/server/appointments";
import { formatAppTime } from "@/lib/datetime";

// "Cine nu e gata" — the front desk's worklist (W9 UI, spec §6.4's last line:
// "the assignment status is visible to the front desk on the day's schedule:
// who is ready, who is not").
//
// ⚠️ A WORKLIST, NOT A SECOND SCHEDULE. It lists only the appointments with
// something outstanding, because that is the list a receptionist acts on. The
// full day already exists one panel over in TodayAppointments, which carries
// the same badge for at-a-glance context. Repeating every appointment here
// would make the panel something to scan rather than something to clear.
//
// Server component: the rows render on the server and only the drill-in
// dialog is client-side, so the day's patient names never enter a client
// bundle they would not otherwise reach.

export function ReadinessPanel({
  appointments,
  readiness,
}: {
  appointments: CalendarAppointment[];
  /** undefined = the lookup failed. Distinct from "everyone is ready". */
  readiness: Map<string, ReadinessRow> | undefined;
}) {
  if (!readiness) {
    // 🔴 An unknown state must not render as an empty (i.e. reassuring) list.
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Starea formularelor nu a putut fi citită.
      </p>
    );
  }

  const outstanding = appointments.filter((a) => {
    const row = readiness.get(a.id);
    return row !== undefined && row.pending > 0;
  });

  if (outstanding.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Toți pacienții de azi au formularele complete.
      </p>
    );
  }

  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {outstanding.map((a) => (
        <li
          key={a.id}
          className="flex flex-wrap items-center justify-between gap-4 bg-card p-4"
        >
          <span className="flex min-w-0 items-center gap-4">
            <span className="shrink-0 font-mono text-sm tabular-nums">
              {formatAppTime(a.startsAt, "HH:mm")}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-mono text-sm">
                {a.patientName}
              </span>
              <ReadinessBadge row={readiness.get(a.id)} />
            </span>
          </span>

          <ReadinessDialog
            appointmentId={a.id}
            patientId={a.patientRef}
            patientName={a.patientName}
            trigger={
              <NMButton
                type="button"
                variant="ghost"
                size="sm"
                hint="Ce formulare lipsesc și de ce i-au fost cerute pacientului"
              >
                Vezi formularele
              </NMButton>
            }
          />
        </li>
      ))}
    </ul>
  );
}
