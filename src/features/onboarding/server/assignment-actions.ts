"use server";

import { z } from "zod";

import {
  assignForAppointment,
  outstandingFormsForAppointment,
  readinessForAppointments,
  type OutstandingForm,
  type ReadinessRow,
} from "@/features/onboarding/server/assign";
import { canSchedule } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Form-assignment actions (W9 UI). The wrapper layer that did not exist —
// assignForAppointment ran only as a side effect of booking, and
// readinessForAppointments had no caller at all.
//
// ⚠️ WHY THIS IS A SEPARATE FILE FROM assign.ts. Marking assign.ts itself
// `"use server"` would export EVERY function in it as a POST endpoint,
// including `assignForAppointment`, whose first parameter carries a
// caller-supplied `practiceId`. A client could then run the engine against any
// practice. The house pattern (documents/server/actions.ts:16-24) is a thin
// action file over a `…ForContext` core, and it exists for exactly this
// reason: the core takes the tenancy, the action derives it.
//
// Every function below therefore derives practiceId from the Clerk session and
// NEVER accepts one.

export type ActionErrorCode = "FORBIDDEN" | "VALIDATION" | "GONE";
const fail = (code: ActionErrorCode, message: string) =>
  ({ ok: false as const, error: { code, message } });

const FORBIDDEN = fail(
  "FORBIDDEN",
  "Rolul dumneavoastră nu are acces la programări.",
);

/**
 * Readiness counts for a set of appointments — "who is ready, who is not".
 *
 * Practice-wide rather than physician-scoped, matching the 0069 policy: this
 * is front-desk work, and an assignment names a FORM, never an answer.
 */
export async function getReadiness(
  input: { appointmentIds: string[] },
): Promise<{ ok: true; rows: ReadinessRow[] } | ReturnType<typeof fail>> {
  const parsed = z
    .object({ appointmentIds: z.array(z.uuid()).max(200) })
    .safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Programări invalide.");

  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return FORBIDDEN;

  const rows = await readinessForAppointments(
    ctx.practiceId,
    parsed.data.appointmentIds,
  );
  return { ok: true as const, rows };
}

/** The drill-in: which forms this appointment is still waiting on, by name. */
export async function listOutstandingForms(
  input: { appointmentId: string },
): Promise<{ ok: true; forms: OutstandingForm[] } | ReturnType<typeof fail>> {
  const parsed = z.object({ appointmentId: z.uuid() }).safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Programare invalidă.");

  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return FORBIDDEN;

  const forms = await outstandingFormsForAppointment(
    ctx.practiceId,
    parsed.data.appointmentId,
  );
  return { ok: true as const, forms };
}

/**
 * Re-run the assignment engine for one appointment.
 *
 * §6.4 says the engine runs "when an appointment is created or its type
 * changes, and again on a schedule before the visit" — this is the manual
 * fourth trigger, for the case where a booking's assignment failed
 * best-effort (the funnel swallows engine errors so a patient standing at the
 * desk still gets their appointment) and the front desk needs to retry.
 *
 * Idempotent: the UNIQUE (appointment_ref, form_template_ref, reason)
 * constraint means re-running adds only what is genuinely new, so a
 * double-click cannot duplicate a patient's paperwork.
 */
export async function reassignForms(
  input: { appointmentId: string; patientId: string },
): Promise<
  | { ok: true; written: number; invitationIssued: boolean }
  | ReturnType<typeof fail>
> {
  const parsed = z
    .object({ appointmentId: z.uuid(), patientId: z.uuid() })
    .safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");

  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return FORBIDDEN;

  try {
    const result = await assignForAppointment({
      practiceId: ctx.practiceId,
      appointmentId: parsed.data.appointmentId,
      patientId: parsed.data.patientId,
    });
    return {
      ok: true as const,
      written: result.written,
      invitationIssued: result.invitationToken !== null,
    };
  } catch {
    // The engine is best-effort by design at the booking funnel; here the user
    // asked for it explicitly, so a failure is worth reporting rather than
    // swallowing.
    return fail("GONE", "Recalcularea formularelor nu a reușit.");
  }
}
