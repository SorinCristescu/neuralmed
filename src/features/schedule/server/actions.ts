"use server";

import { z } from "zod";

import {
  bookAppointmentForContext,
  cancelAppointmentForContext,
  confirmAppointmentForContext,
  listCalendarDataForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";
import { appInstant } from "@/features/schedule/appInstant";
import { canSchedule, NO_SCHEDULE_RIGHT } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Schedule actions (TASK-047, PRD § API — schedule.*). Thin Clerk + Zod
// boundary over appointments.ts. Every action checks the right to schedule
// (canSchedule, ticket #4): the page guard alone left the actions callable by
// a member with no role. Channel provenance is decided HERE — a staff session
// always books as 'staff'; the WhatsApp agent uses its own worker path with
// channel 'whatsapp'.

const FORBIDDEN = {
  ok: false as const,
  error: {
    code: "FORBIDDEN" as const,
    message: NO_SCHEDULE_RIGHT,
  },
};

/** The member's context when they may work the calendar, else null. */
async function requireSchedule() {
  const ctx = await getPracticeContext();
  return canSchedule(ctx) ? ctx : null;
}

// The calendar sends Romania wall time; appInstant turns it into a UTC instant.
const isoDate = appInstant;

const rangeSchema = z.object({ from: isoDate, to: isoDate });

export async function getCalendarData(input: z.infer<typeof rangeSchema>) {
  const parsed = rangeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await requireSchedule();
  if (!ctx) return FORBIDDEN;
  return listCalendarDataForContext(ctx, parsed.data);
}

const bookSchema = z.object({
  visitTypeId: z.uuid(),
  physicianId: z.uuid(),
  startsAt: isoDate,
  patient: z.object({
    name: z.string().min(1).max(255),
    phone: z.string().min(6).max(32),
  }),
});

export async function bookAppointment(input: z.infer<typeof bookSchema>) {
  const parsed = bookSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await requireSchedule();
  if (!ctx) return FORBIDDEN;
  return bookAppointmentForContext(ctx, { ...parsed.data, channel: "staff" });
}

const rescheduleSchema = z.object({
  appointmentId: z.uuid(),
  startsAt: isoDate,
  physicianId: z.uuid().optional(),
});

export async function rescheduleAppointment(
  input: z.infer<typeof rescheduleSchema>,
) {
  const parsed = rescheduleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await requireSchedule();
  if (!ctx) return FORBIDDEN;
  return rescheduleAppointmentForContext(ctx, parsed.data);
}

const cancelSchema = z.object({ appointmentId: z.uuid() });

export async function cancelAppointment(input: z.infer<typeof cancelSchema>) {
  const parsed = cancelSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await requireSchedule();
  if (!ctx) return FORBIDDEN;
  return cancelAppointmentForContext(ctx, parsed.data);
}

export async function confirmAppointment(input: z.infer<typeof cancelSchema>) {
  const parsed = cancelSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await requireSchedule();
  if (!ctx) return FORBIDDEN;
  return confirmAppointmentForContext(ctx, parsed.data);
}
