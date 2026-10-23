"use server";

import { z } from "zod";

import {
  bookAppointmentForContext,
  cancelAppointmentForContext,
  confirmAppointmentForContext,
  listCalendarDataForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";
import { getPracticeContext } from "@/lib/auth/context";
import { parseAppInstant } from "@/lib/datetime";

// Schedule actions (TASK-047, PRD § API — schedule.*). Thin Clerk + Zod
// boundary over appointments.ts. The whole staff works the calendar
// (physicians, assistants, owner-admins), so the gate is practice
// membership, not a role. Channel provenance is decided HERE — a staff
// session always books as 'staff'; the WhatsApp agent uses its own worker
// path with channel 'whatsapp'.

// The calendar sends Romania wall time without an offset ("2026-10-23T10:00:00",
// lib/datetime); an instant with an offset is accepted as that instant. Both
// leave here as a UTC ISO instant.
const isoDate = z
  .string()
  .refine((v) => !Number.isNaN(parseAppInstant(v).getTime()), "Dată invalidă.")
  .transform((v) => parseAppInstant(v).toISOString());

const rangeSchema = z.object({ from: isoDate, to: isoDate });

export async function getCalendarData(input: z.infer<typeof rangeSchema>) {
  const parsed = rangeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await getPracticeContext();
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
  const ctx = await getPracticeContext();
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
  const ctx = await getPracticeContext();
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
  const ctx = await getPracticeContext();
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
  const ctx = await getPracticeContext();
  return confirmAppointmentForContext(ctx, parsed.data);
}
