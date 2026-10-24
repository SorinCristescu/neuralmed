"use server";

import { z } from "zod";

import {
  bookAppointmentForContext,
  cancelAppointmentForContext,
  confirmAppointmentForContext,
  listCalendarDataForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";
import { registerDirectArrivalForContext } from "@/features/schedule/server/direct-arrival";
import { newPatientSchema, personFrom } from "@/features/patients/newPatientSchema";
import { searchPatients } from "@/features/patients/server/identity";
import { appInstant } from "@/features/schedule/appInstant";
import { canSchedule, NO_ROLE_YET } from "@/lib/auth/capabilities";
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
    message: NO_ROLE_YET,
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
// «Da, e aceeași persoană» also carries the email typed for the new patient,
// or «Fără email» with the reason (#75).
const chosenSchema = z.object({
  patientId: z.uuid(),
  email: z.union([z.email("Adresă de email invalidă.").max(255), z.literal("")]).optional().nullable(),
  noEmail: z.boolean().optional(),
  noEmailReason: z.string().trim().max(200, "Motiv prea lung.").optional().nullable(),
});
const patientSchema = z.union([chosenSchema, newPatientSchema]);

/** A patient from the search, or a new one through Potrivirea pacientului. */
function bookingPatient(patient: z.infer<typeof patientSchema>) {
  return "patientId" in patient
    ? {
        patientId: patient.patientId,
        email: patient.noEmail ? null : patient.email || null,
        noEmailReason: patient.noEmail ? patient.noEmailReason || null : null,
      }
    : { ...personFrom(patient), confirmedNew: patient.confirmedNew, whenUnsure: "ask" as const };
}

const bookSchema = z.object({
  visitTypeId: z.uuid(),
  physicianId: z.uuid(),
  startsAt: isoDate,
  patient: patientSchema,
  sendForms: z.boolean().optional(),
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
  return bookAppointmentForContext(ctx, { ...rest, channel: "staff", patient: bookingPatient(patient) });
}

// «Pacient sosit» (spec #1, D7): the booking without a date or the forms
// switch — an appointment now on the Canal «direct». startsAt only after a
// conflict: a free hour later today.
const directArrivalSchema = bookSchema
  .omit({ startsAt: true, sendForms: true })
  .extend({ startsAt: isoDate.optional() });

export async function registerDirectArrival(input: z.input<typeof directArrivalSchema>) {
  const parsed = directArrivalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Date invalide." },
    };
  }
  const ctx = await requireSchedule();
  if (!ctx) return FORBIDDEN;
  const { patient, ...rest } = parsed.data;
  return registerDirectArrivalForContext(ctx, { ...rest, patient: bookingPatient(patient) });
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
