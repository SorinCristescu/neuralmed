import {
  bookAppointmentForContext,
  type BookingPatient,
  type ScheduleFailure,
} from "@/features/schedule/server/appointments";
import { listSlots } from "@/features/schedule/server/slots";
import type { PracticeContext } from "@/lib/auth/context";
import { formatAppTime, fromAppTime } from "@/lib/datetime";

// Pacient sosit (spec #1, D7; ticket #10). A patient who walks in without an
// appointment is found or registered through Potrivirea pacientului, like
// every other booking, and gets an appointment on the Canal «direct»: now,
// or, when the physician is busy, at a free hour later TODAY. The booking
// funnel makes it confirmed and sends nothing (bookAppointmentForContext).

const appDay = (d: Date) => formatAppTime(d, "yyyy-MM-dd");

/** The last instant of Romania's today. */
function endOfAppDay(now: Date): Date {
  return fromAppTime(`${appDay(now)}T23:59:59`);
}

export async function registerWalkInForContext(
  ctx: PracticeContext,
  params: {
    visitTypeId: string;
    physicianId: string;
    patient: BookingPatient;
    /** A free hour later today, chosen after a conflict. Left out: now. */
    startsAt?: Date | string;
  },
): Promise<{ ok: true; appointmentId: string; patientId: string; notice?: string } | ScheduleFailure> {
  const now = new Date();
  const startsAt = params.startsAt ? new Date(params.startsAt) : now;
  if (Number.isNaN(startsAt.getTime()) || appDay(startsAt) !== appDay(now)) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Pacientul sosit se programează doar pentru azi." },
    };
  }

  const result = await bookAppointmentForContext(ctx, {
    visitTypeId: params.visitTypeId,
    physicianId: params.physicianId,
    startsAt,
    patient: params.patient,
    channel: "direct",
  });
  if (result.ok || result.error.code !== "CONFLICT") return result;

  // The physician is with someone: offer the free hours left today, not
  // the next days the calendar's conflict proposes.
  const today = await listSlots({
    practiceId: ctx.practiceId,
    visitTypeId: params.visitTypeId,
    from: now,
    to: endOfAppDay(now),
    physicianId: params.physicianId,
  }).catch(() => []);
  return {
    ok: false,
    error: {
      code: "CONFLICT",
      message: "Medicul este ocupat acum.",
      alternatives: today.filter((s) => new Date(s.startsAt) > now).slice(0, 4),
    },
  };
}
