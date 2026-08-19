import Link from "next/link";

import type {
  AppointmentStatus,
  CalendarAppointment,
} from "@/features/schedule/server/appointments";
import { ReadinessBadge } from "@/components/features/onboarding/OutstandingWork";
import type { ReadinessRow } from "@/features/onboarding/server/assign";
import { formatAppTime } from "@/lib/datetime";

// Today's schedule on the Azi page. Each card opens the patient's record —
// that is where a consultation starts, so the day's list stays a list and
// the clinician always sees who they are about to record before recording.

const STATUS_LABELS: Record<AppointmentStatus, string> = {
  booked: "Programat",
  confirmed: "Confirmat",
  completed: "Încheiat",
  no_show: "Neprezentat",
  cancelled: "Anulat",
};

export function TodayAppointments({
  appointments,
  memberId,
  isPhysician,
  readiness,
}: {
  appointments: CalendarAppointment[];
  memberId: string;
  isPhysician: boolean;
  /**
   * Form readiness per appointment id (W9). Optional so the component still
   * renders if the readiness read fails — the day's schedule must appear even
   * when the paperwork lookup does not, the same "best-effort panel" rule the
   * patient record uses for its lab reads.
   */
  readiness?: Map<string, ReadinessRow>;
}) {
  if (appointments.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Nicio programare astăzi.
      </p>
    );
  }

  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {appointments.map((a) => (
        <li key={a.id} className="bg-card">
          <Link
            href={`/patients/${a.patientRef}`}
            className="group flex flex-wrap items-center justify-between gap-4 p-4 transition-colors duration-150 ease-out hover:bg-primary"
          >
            <span className="flex min-w-0 items-center gap-4">
              <span className="shrink-0 font-mono text-sm tabular-nums text-foreground group-hover:text-white">
                {formatAppTime(a.startsAt, "HH:mm")}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-mono text-sm text-foreground group-hover:text-white">
                  {a.patientName}
                </span>
                {/* Secondary line and badge only lighten enough to stay
                    legible on the indigo hover — they are not promoted to
                    full white, so the name and time still lead. */}
                <span className="block truncate font-mono text-[11px] uppercase tracking-[0.04em] text-faint group-hover:text-white/70">
                  {a.visitTypeName}
                  {!(isPhysician && a.physician.id === memberId) &&
                    ` · ${a.physician.name}`}
                </span>
                {/* W9 readiness. Rendered only when the lookup succeeded —
                    an absent map means "we do not know", which must not read
                    as "nothing outstanding". */}
                {readiness && (
                  <ReadinessBadge
                    row={readiness.get(a.id)}
                    className="mt-1 group-hover:text-white/80"
                  />
                )}
              </span>
            </span>

            {/* Status badge becomes the call to action on hover. Both labels
                occupy the SAME grid cell, so the badge is already as wide as
                the longer of the two and nothing shifts on hover. Visibility
                rather than `hidden`: an unlayered .hidden injected by
                translation extensions outranks Tailwind's utility. */}
            <span className="grid shrink-0 place-items-center bg-surface-card px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground group-hover:bg-white/15 group-hover:text-white">
              <span className="col-start-1 row-start-1 group-hover:invisible">
                {STATUS_LABELS[a.status] ?? a.status}
              </span>
              <span className="invisible col-start-1 row-start-1 group-hover:visible">
                Vezi pacient
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
