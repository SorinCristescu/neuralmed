import {
  bookAppointmentForContext,
  failure,
  type BookingDeps,
  type BookingPatient,
  type BookingResult,
} from "@/features/schedule/server/appointments";
import { listSlots } from "@/features/schedule/server/slots";
import type { PracticeContext } from "@/lib/auth/context";
import { formatAppTime, fromAppTime } from "@/lib/datetime";

// Pacient sosit (spec #1, D7; ticket #10). A patient Venit direct, with no
// appointment, is found or registered through Potrivirea pacientului like
// every other booking, and gets an appointment on the Canal «direct»: now,
// or, when the physician is busy, at a free hour later TODAY. The booking
// funnel makes it confirmed and sends nothing (bookAppointmentForContext).

const appDay = (d: Date) => formatAppTime(d, "yyyy-MM-dd");

export async function registerDirectArrivalForContext(
  ctx: PracticeContext,
  params: {
    visitTypeId: string;
    physicianId: string;
    patient: BookingPatient;
    /** A free hour later today, chosen after a conflict. Left out: now. */
    startsAt?: Date | string;
  },
  deps: BookingDeps = {},
): Promise<BookingResult> {
  const now = new Date();
  const startsAt = params.startsAt ? new Date(params.startsAt) : now;
  if (Number.isNaN(startsAt.getTime()) || appDay(startsAt) !== appDay(now)) {
    return failure("VALIDATION", "Pacientul sosit se programează doar pentru azi.");
  }

  const result = await bookAppointmentForContext(ctx, {
    visitTypeId: params.visitTypeId,
    physicianId: params.physicianId,
    startsAt,
    patient: params.patient,
    channel: "direct",
  }, deps);
  if (result.ok || result.error.code !== "CONFLICT") return result;

  // The physician is with someone: offer the free hours left today (Romania's
  // day), not the next days the calendar's conflict proposes.
  const today = await listSlots({
    practiceId: ctx.practiceId,
    visitTypeId: params.visitTypeId,
    from: now,
    to: fromAppTime(`${appDay(now)}T23:59:59`),
    physicianId: params.physicianId,
  }).catch(() => []);
  return failure(
    "CONFLICT",
    "Medicul este ocupat acum.",
    today.filter((s) => new Date(s.startsAt) > now).slice(0, 4),
  );
}
