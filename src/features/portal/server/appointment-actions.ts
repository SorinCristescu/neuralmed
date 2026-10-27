"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { portalContextFromClerk } from "@/features/portal/server/actions";
import { actOnPortalAppointment, type PortalAppointmentAction } from "@/features/portal/server/appointments";
import type { KeyActionResult } from "@/features/schedule/server/action-link";

// «Confirm prezența», «Mut», «Anulez» from the portal (ticket #86).
//
// 🔴 The boundary (see declaration-actions.ts): these take NO context. The
// account comes from the verified Clerk session, and appointments.ts checks
// that the Programare belongs to one of its Pacienți; anything else answers
// «invalid», exactly like an id that does not exist.

const id = z.uuid();

async function act(appointmentId: string, action: PortalAppointmentAction): Promise<KeyActionResult> {
  if (!id.safeParse(appointmentId).success) return { ok: false, reason: "invalid" };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false, reason: "invalid" };
  const result = await actOnPortalAppointment(ctx, appointmentId, action);
  if (result.ok) revalidatePath("/portal", "layout");
  return result;
}

export async function confirmMyAppointment(appointmentId: string): Promise<KeyActionResult> {
  return act(appointmentId, { kind: "confirm" });
}

export async function cancelMyAppointment(appointmentId: string): Promise<KeyActionResult> {
  return act(appointmentId, { kind: "cancel" });
}

export async function moveMyAppointment(appointmentId: string, startsAt: string): Promise<KeyActionResult> {
  if (typeof startsAt !== "string" || startsAt.length > 40) return { ok: false, reason: "unavailable" };
  return act(appointmentId, { kind: "move", startsAt });
}
