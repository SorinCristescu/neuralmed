"use server";

import { z } from "zod";

import { isDemo } from "@/lib/demo/mode";

import { isAllowedPushEndpoint } from "@/features/notifications/server/push";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import {
  deletePatientSubscription,
  getPatientPrefs,
  hasPatientSubscription,
  savePatientPrefs,
  savePatientSubscription,
  type PatientPrefs,
} from "@/features/portal/server/push";

// Profil › Notificări in the portal (ticket #89).
//
// 🔴 The boundary (see declaration-actions.ts): no context from the client.
// Every device and preference belongs to the verified Clerk account; an
// endpoint of another account is never touched.

const endpoint = z.string().url().max(1000).refine(isAllowedPushEndpoint);
const subscription = z.object({ endpoint, p256dh: z.string().min(1).max(255), auth: z.string().min(1).max(255) });

async function account(): Promise<string | null> {
  // The demo Pacient has no devices and no recall e-mails to choose (#95).
  if (isDemo()) return null;
  return (await portalContextFromClerk())?.clerkUserId ?? null;
}

export async function getMyNotificationPrefs(): Promise<PatientPrefs | null> {
  const id = await account();
  return id ? getPatientPrefs(id) : null;
}

export async function setMyNotificationPrefs(input: Partial<PatientPrefs>): Promise<{ ok: boolean }> {
  const parsed = z.object({ push: z.boolean().optional(), recall: z.boolean().optional() }).safeParse(input);
  const id = await account();
  if (!parsed.success || !id) return { ok: false };
  await savePatientPrefs(id, parsed.data);
  return { ok: true };
}

export async function enrolMyDevice(input: z.input<typeof subscription>): Promise<{ ok: boolean }> {
  const parsed = subscription.safeParse(input);
  const id = await account();
  if (!parsed.success || !id) return { ok: false };
  return savePatientSubscription(id, parsed.data);
}

export async function isMyDeviceEnrolled(value: string): Promise<boolean> {
  const id = await account();
  return id && endpoint.safeParse(value).success ? hasPatientSubscription(id, value) : false;
}

export async function withdrawMyDevice(value: string): Promise<void> {
  const id = await account();
  if (id && endpoint.safeParse(value).success) await deletePatientSubscription(id, value);
}
