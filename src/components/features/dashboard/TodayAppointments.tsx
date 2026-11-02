import type {
  AppointmentStatus,
  CalendarAppointment,
} from "@/features/schedule/server/appointments";
import { DayList, DayRow } from "@/components/features/dashboard/DayList";
import { TeleconsultRowLive } from "@/components/features/telemedicine/live/TeleconsultLive";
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
    <DayList>
      {appointments.map((a) => (
        <DayRow
          key={a.id}
          href={`/patients/${a.patientRef}`}
          lead={formatAppTime(a.startsAt, "HH:mm")}
          title={a.patientName}
          meta={
            (a.modality === "video" ? "Teleconsultație · " : "") +
            a.visitTypeName +
            (isPhysician && a.physician.id === memberId ? "" : ` · ${a.physician.name}`)
          }
          // W9 readiness. Rendered only when the lookup succeeded — an absent
          // map means "we do not know", which must not read as "nothing
          // outstanding".
          extra={
            readiness && (
              <ReadinessBadge
                row={readiness.get(a.id)}
                className="mt-1 group-hover:text-white/80"
              />
            )
          }
          // A Teleconsultație's live state and the way into the call (#253).
          aside={a.modality === "video" ? <TeleconsultRowLive appointmentId={a.id} /> : undefined}
          badge={STATUS_LABELS[a.status] ?? a.status}
          hoverLabel="Vezi pacient"
          hint={
            isPhysician
              ? "Fișa pacientului, de unde începeți consultația"
              : "Fișa pacientului: date, istoric, formulare și programări"
          }
        />
      ))}
    </DayList>
  );
}
