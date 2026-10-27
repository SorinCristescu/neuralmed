"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { portalContextFromClerk } from "@/features/portal/server/actions";
import { bookFromPortal, portalBookingSlots, type PortalBookingResult } from "@/features/portal/server/booking";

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

export async function bookMyAppointment(
  input: z.infer<typeof choice> & { startsAt: string },
): Promise<PortalBookingResult> {
  const parsed = choice.extend({ startsAt: z.string().max(40) }).safeParse(input);
  const ctx = parsed.success ? await portalContextFromClerk() : null;
  if (!parsed.success || !ctx) return { ok: false, reason: "invalid" };
  const result = await bookFromPortal(ctx, parsed.data);
  if (result.ok) revalidatePath("/portal", "layout");
  return result;
}
