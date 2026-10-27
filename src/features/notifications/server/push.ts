import "server-only";
import { isDemo } from "@/lib/demo/mode";

import webpush from "web-push";
import { eq, inArray } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { pushSubscriptions } from "@/lib/db/tier1/schema";

// Web Push (VAPID) send path (TASK-063). HIGH-priority notifications get an
// off-platform nudge — deliberately CONTENT-MINIMAL (§4): "you have a new
// alert," never the clinical detail. The full detail is in-app, after auth.
//
// VAPID keys come from env (the founder generates them once with
// `npx web-push generate-vapid-keys`). Absent keys → the whole path is a
// no-op: the in-app notification (the durable channel) is unaffected.

const PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY ?? "";
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY ?? "";
const SUBJECT = process.env.VAPID_SUBJECT ?? "mailto:office@neuralmed.io";

let configured = false;
function ensureConfigured(): boolean {
  if (configured) return true;
  if (!PUBLIC_KEY || !PRIVATE_KEY) return false;
  webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
  configured = true;
  return true;
}

// The browser needs the public key to subscribe. Empty string when push is
// not configured — the client hides the enable toggle.
export function pushPublicKey(): string {
  return PUBLIC_KEY;
}

export type PushSubscriptionInput = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

// SSRF guard: the endpoint is client-supplied and the server later POSTs to
// it (web-push). Restrict to HTTPS on the known browser push services, so a
// crafted subscription can't point us at internal hosts / cloud metadata.
const ALLOWED_PUSH_HOSTS = [
  "fcm.googleapis.com", // Chrome / Android
  "android.googleapis.com", // legacy GCM
  ".push.services.mozilla.com", // Firefox
  ".notify.windows.com", // Edge / Windows (WNS)
  ".push.apple.com", // Safari (APNs Web Push)
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return ALLOWED_PUSH_HOSTS.some((h) =>
    h.startsWith(".") ? host.endsWith(h) : host === h,
  );
}

export async function saveSubscription(
  memberId: string,
  sub: PushSubscriptionInput,
): Promise<void> {
  // Defense in depth — never persist an endpoint we wouldn't POST to.
  if (!isAllowedPushEndpoint(sub.endpoint)) {
    throw new Error("push endpoint host not allowed");
  }
  // Re-subscribing the same endpoint (e.g. after a browser refresh) re-points
  // it at the current member and refreshes the keys.
  await db1
    .insert(pushSubscriptions)
    .values({ memberId, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { memberId, p256dh: sub.p256dh, auth: sub.auth },
    });
}

export async function deleteSubscription(endpoint: string): Promise<void> {
  await db1
    .delete(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, endpoint));
}

// Content-minimal payload — no patient identity, no clinical signal.
export type PushPayload = { title: string; body: string; url: string; tag?: string };

export type PushSender = (
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
) => Promise<{ statusCode?: number }>;

export const defaultSender: PushSender = (sub, payload) =>
  webpush.sendNotification(sub, payload) as Promise<{ statusCode?: number }>;

/**
 * Whether a send may go out at all: the demo sends nothing to a real device,
 * and the real transport needs the VAPID keys. An injected sender (tests)
 * needs neither.
 */
export function canSend(sender: PushSender): boolean {
  if (sender !== defaultSender) return true;
  return !isDemo() && ensureConfigured();
}

/**
 * Send one payload to these devices. Returns how many took it and the
 * endpoints that are gone (404/410), for the caller to prune from its own
 * table. Other errors (transient) are swallowed: push is best-effort.
 */
export async function deliverPush(
  subs: { endpoint: string; p256dh: string; auth: string }[],
  payload: PushPayload,
  sender: PushSender,
): Promise<{ sent: number; dead: string[] }> {
  const body = JSON.stringify(payload);
  let sent = 0;
  const dead: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body);
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) dead.push(s.endpoint);
      }
    }),
  );
  return { sent, dead };
}

// Send a content-minimal push to every device of the given members. Dead
// endpoints (404/410) are pruned. Best-effort: a push failure never blocks
// the in-app notification. `sender` is injectable for tests.
export async function sendPushToMembers(
  memberIds: string[],
  payload: PushPayload,
  sender: PushSender = defaultSender,
): Promise<{ sent: number }> {
  if (memberIds.length === 0) return { sent: 0 };
  // Demo deployment: no push to anyone's device (docs/plans/cabinet-demo.md);
  // absent VAPID keys → the real path is a silent no-op.
  if (!canSend(sender)) return { sent: 0 };

  const subs = await db1
    .select({
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .where(inArray(pushSubscriptions.memberId, memberIds));

  const { sent, dead } = await deliverPush(subs, payload, sender);
  if (dead.length > 0) {
    await db1
      .delete(pushSubscriptions)
      .where(inArray(pushSubscriptions.endpoint, dead));
  }
  return { sent };
}
