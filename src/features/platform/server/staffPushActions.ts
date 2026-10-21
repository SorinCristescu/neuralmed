"use server";

import { z } from "zod";

import { isAllowedPushEndpoint } from "@/features/notifications/server/push";
import {
  deleteStaffSubscription,
  hasStaffSubscription,
  saveStaffSubscription,
} from "@/features/platform/server/staffNotify";
import { getPlatformContext } from "@/lib/auth/platform-context";

// Platform → Profil → Notificări: enrol this device for staff notifications
// (new demo requests and the like). Platform staff only; same SSRF guard on
// the endpoint as the practice push actions.

const endpointSchema = z.string().url().refine(isAllowedPushEndpoint);
const subSchema = z.object({
  endpoint: endpointSchema,
  p256dh: z.string().min(1).max(255),
  auth: z.string().min(1).max(255),
});

export async function getStaffPushStatus(input: { endpoint: string }): Promise<{ enrolled: boolean }> {
  const ctx = await getPlatformContext();
  const endpoint = endpointSchema.safeParse(input.endpoint);
  if (!ctx || !endpoint.success) return { enrolled: false };
  return { enrolled: await hasStaffSubscription(ctx.clerkUserId, endpoint.data) };
}

export async function subscribeStaffPush(input: z.infer<typeof subSchema>): Promise<{ ok: boolean }> {
  const ctx = await getPlatformContext();
  const parsed = subSchema.safeParse(input);
  if (!ctx || !parsed.success) return { ok: false };
  return saveStaffSubscription(ctx.clerkUserId, parsed.data);
}

export async function unsubscribeStaffPush(input: { endpoint: string }): Promise<{ ok: boolean }> {
  const ctx = await getPlatformContext();
  if (!ctx || !input.endpoint) return { ok: false };
  await deleteStaffSubscription(ctx.clerkUserId, input.endpoint);
  return { ok: true };
}
