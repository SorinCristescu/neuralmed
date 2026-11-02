"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { portalContextFromClerk } from "@/features/portal/server/actions";
import { bookFromPortal, portalBookingSlots, type PortalBookingResult } from "@/features/portal/server/booking";
import { fillIdentity, recordAcceptance, type AcceptanceResult, type IdentityResult } from "@/features/telemedicine/server/portal";

// «Programare nouă» from the portal (ticket #87).
//
// 🔴 The boundary (see declaration-actions.ts): these take NO context. The
// account comes from the verified Clerk session; booking.ts checks every id
// the form sends against what this account may book.

const choice = z.object({
  patientId: z.uuid(),
  practiceId: z.uuid(),
  visitTypeId: z.uuid(),
  physicianId: z.uuid(),
});

/** The free hours, as ISO instants, for the choice made in the form. */
export async function getBookingHours(input: z.infer<typeof choice>): Promise<{ ok: true; hours: string[] } | { ok: false }> {
  const parsed = choice.safeParse(input);
  const ctx = parsed.success ? await portalContextFromClerk() : null;
  if (!parsed.success || !ctx) return { ok: false };
  const result = await portalBookingSlots(ctx, parsed.data);
  return result.ok ? { ok: true, hours: result.slots.map((s) => s.startsAt.toISOString()) } : { ok: false };
}

const acceptance = z.object({ infoVersion: z.string().max(32), scribeConsent: z.boolean() });

export async function bookMyAppointment(
  input: z.infer<typeof choice> & { startsAt: string; acceptance?: z.infer<typeof acceptance> },
): Promise<PortalBookingResult> {
  const parsed = choice.extend({ startsAt: z.string().max(40), acceptance: acceptance.optional() }).safeParse(input);
  const ctx = parsed.success ? await portalContextFromClerk() : null;
  if (!parsed.success || !ctx) return { ok: false, reason: "invalid" };
  const result = await bookFromPortal(ctx, parsed.data);
  if (result.ok) revalidatePath("/portal", "layout");
  return result;
}

/** A Teleconsultație needs the CNP (#252): fills only what the cabinet does not have. */
export async function saveMyCnp(input: { patientId: string; cnp: string }): Promise<IdentityResult> {
  const parsed = z.object({ patientId: z.uuid(), cnp: z.string().max(20) }).safeParse(input);
  const ctx = parsed.success ? await portalContextFromClerk() : null;
  if (!parsed.success || !ctx) return { ok: false, message: "Date invalide." };
  return fillIdentity(ctx, parsed.data);
}

/** Booked by the cabinet: the patient accepts the information in the portal before the call (#252, Q-D1). */
export async function acceptMyTeleconsult(input: {
  appointmentId: string;
  patientId: string;
  infoVersion: string;
  scribeConsent: boolean;
}): Promise<AcceptanceResult> {
  const parsed = z
    .object({ appointmentId: z.uuid(), patientId: z.uuid(), infoVersion: z.string().max(32), scribeConsent: z.boolean() })
    .safeParse(input);
  const ctx = parsed.success ? await portalContextFromClerk() : null;
  if (!parsed.success || !ctx) return { ok: false, message: "Date invalide." };
  const result = await recordAcceptance(ctx, parsed.data);
  if (result.ok) revalidatePath(`/portal/programari/${parsed.data.appointmentId}`);
  return result;
}
