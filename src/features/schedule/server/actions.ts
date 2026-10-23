"use server";

import { z } from "zod";

import {
  bookAppointmentForContext,
  cancelAppointmentForContext,
  confirmAppointmentForContext,
  listCalendarDataForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";
import { searchPatients } from "@/features/patients/server/identity";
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

// Who the booking is for: a patient chosen from the search, or a new one with
// Câmpurile minime (spec #1, D4/D5). A new patient goes through Potrivirea
// pacientului with "ask": the calendar gets CONFIRM_PATIENT back when the
// phone belongs to someone else, and resubmits with the choice.
const bookSchema = z.object({
  visitTypeId: z.uuid(),
  physicianId: z.uuid(),
  startsAt: isoDate,
  patient: z.union([
    z.object({ patientId: z.uuid() }),
    z.object({
      firstName: z.string().trim().min(1).max(120),
      familyName: z.string().trim().min(1).max(120),
      // Null only with «Fără telefon» (D9).
      phone: z.string().trim().min(6).max(32).nullable(),
      noPhone: z.boolean().optional(),
      email: z.union([z.email().max(255), z.literal("")]).optional().nullable(),
      cnp: z.string().trim().max(13).optional().nullable(),
      dateOfBirth: z.union([z.iso.date(), z.literal("")]).optional().nullable(),
      confirmedNew: z.boolean().optional(),
    }),
  ]),
  sendForms: z.boolean().optional(),
})
  // A phone, unless «Fără telefon» was ticked.
  .refine((v) => "patientId" in v.patient || v.patient.noPhone || Boolean(v.patient.phone), {
    message: "Telefonul este obligatoriu (sau bifați «Fără telefon»).",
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
  const { patient, ...rest } = parsed.data;
  return bookAppointmentForContext(ctx, {
    ...rest,
    channel: "staff",
    patient:
      "patientId" in patient
        ? { patientId: patient.patientId }
        : {
            ...patient,
            name: `${patient.firstName} ${patient.familyName}`,
            phone: patient.noPhone ? null : patient.phone,
            email: patient.email || null,
            cnp: patient.cnp || null,
            dateOfBirth: patient.dateOfBirth || null,
            whenUnsure: "ask",
          },
  });
}

const searchSchema = z.object({ q: z.string().max(80) });

/** The cabinet's patients matching what the booking dialog's search box holds. */
export async function searchPatientsForBooking(input: z.infer<typeof searchSchema>) {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { ok: true as const, patients: [] };
  const ctx = await requireSchedule();
  if (!ctx) return FORBIDDEN;
  return { ok: true as const, patients: await searchPatients(ctx, parsed.data.q) };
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
