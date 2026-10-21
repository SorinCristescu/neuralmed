import "server-only";
import { isDemo } from "@/lib/demo/mode";

import { and, eq } from "drizzle-orm";
import webpush from "web-push";

import {
  isAllowedPushEndpoint,
  pushPublicKey,
  type PushPayload,
  type PushSubscriptionInput,
} from "@/features/notifications/server/push";
import { db1 } from "@/lib/db/tier1/client";
import { platformPushSubscriptions } from "@/lib/db/tier1/schema";

// Staff notifications (W5 — TASK-115): the practice web-push pattern,
// re-keyed on the staff member's Clerk id (staff are not tier1.members).
// Same SSRF discipline: only allowlisted push endpoints are stored or sent
// to. Content is business-minimal (IDs/labels — this plane has no PHI to
// leak, but the habit stays).

export { pushPublicKey };

export async function saveStaffSubscription(
  clerkUserId: string,
  sub: PushSubscriptionInput,
): Promise<{ ok: boolean }> {
  if (!isAllowedPushEndpoint(sub.endpoint)) return { ok: false };
  await db1
    .insert(platformPushSubscriptions)
    .values({
      clerkUserId,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
    })
    .onConflictDoUpdate({
      target: platformPushSubscriptions.endpoint,
      set: { clerkUserId, p256dh: sub.p256dh, auth: sub.auth },
    });
  return { ok: true };
}

// Platform → Profil → Notificări: is THIS device enrolled for this staff
// member, and the opt-out. Only the platform row goes: the browser keeps its
// subscription, which the practice notifications may share.
export async function hasStaffSubscription(clerkUserId: string, endpoint: string): Promise<boolean> {
  const [row] = await db1
    .select({ id: platformPushSubscriptions.id })
    .from(platformPushSubscriptions)
    .where(
      and(
        eq(platformPushSubscriptions.clerkUserId, clerkUserId),
        eq(platformPushSubscriptions.endpoint, endpoint),
      ),
    )
    .limit(1);
  return !!row;
}

export async function deleteStaffSubscription(clerkUserId: string, endpoint: string): Promise<void> {
  await db1
    .delete(platformPushSubscriptions)
    .where(
      and(
        eq(platformPushSubscriptions.clerkUserId, clerkUserId),
        eq(platformPushSubscriptions.endpoint, endpoint),
      ),
    );
}

type StaffPushSender = (
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
) => Promise<unknown>;

function configuredSender(): StaffPushSender | null {
  if (isDemo()) return null; // demo deployment: no staff push
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ?? "mailto:contact@neuralmed.ro",
    publicKey,
    privateKey,
  );
  return (sub, payload) => webpush.sendNotification(sub, payload);
}

// Broadcast to EVERY subscribed staff device — the platform team is small
// by definition; routing per role can come with real volume. Sender is
// injectable for tests; without VAPID keys the default path no-ops.
export async function notifyPlatformStaff(
  payload: PushPayload,
  sender?: StaffPushSender,
): Promise<{ sent: number }> {
  const send = sender ?? configuredSender();
  if (!send) return { sent: 0 };

  const subs = await db1.select().from(platformPushSubscriptions);
  let sent = 0;
  await Promise.all(
    subs
      .filter((s) => isAllowedPushEndpoint(s.endpoint))
      .map(async (s) => {
        try {
          await send(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify(payload),
          );
          sent++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            await db1
              .delete(platformPushSubscriptions)
              .where(eq(platformPushSubscriptions.endpoint, s.endpoint));
          }
        }
      }),
  );
  return { sent };
}
