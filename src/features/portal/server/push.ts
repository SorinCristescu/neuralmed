import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import {
  canSend,
  defaultSender,
  deliverPush,
  isAllowedPushEndpoint,
  type PushPayload,
  type PushSender,
} from "@/features/notifications/server/push";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { patientNotificationPrefs, patientPushSubscriptions } from "@/lib/db/tier1/schema";

// Push for the Cont de pacient (ticket #89). The account enrols its devices
// from Profil › Notificări (the portal's own service worker, /portal-sw.js);
// the cabinet's events (a Programare confirmed, moved, cancelled, reminded;
// a document; #90's Mesaje) reach every device of every account that sees
// that Pacient, unless the account turned push off.
//
// Content-minimal, like the members' push: no diagnosis, no clinical word,
// only what the e-mail beside it already says, and a link into the portal,
// where the rest is behind the sign-in.

export type PatientPrefs = { push: boolean; recall: boolean };
const DEFAULT_PREFS: PatientPrefs = { push: true, recall: true };

export async function getPatientPrefs(clerkUserId: string): Promise<PatientPrefs> {
  const [row] = await db1
    .select({ push: patientNotificationPrefs.push, recall: patientNotificationPrefs.recall })
    .from(patientNotificationPrefs)
    .where(eq(patientNotificationPrefs.clerkUserId, clerkUserId));
  return row ?? DEFAULT_PREFS;
}

export async function savePatientPrefs(clerkUserId: string, prefs: Partial<PatientPrefs>): Promise<PatientPrefs> {
  const next = { ...(await getPatientPrefs(clerkUserId)), ...prefs };
  await db1
    .insert(patientNotificationPrefs)
    .values({ clerkUserId, ...next })
    .onConflictDoUpdate({ target: patientNotificationPrefs.clerkUserId, set: { ...next, updatedAt: sql`now()` } });
  return next;
}

export type DeviceSubscription = { endpoint: string; p256dh: string; auth: string };

/** Enrol this device for the account. A device enrolled by another account moves to this one. */
export async function savePatientSubscription(clerkUserId: string, sub: DeviceSubscription): Promise<{ ok: boolean }> {
  if (!isAllowedPushEndpoint(sub.endpoint)) return { ok: false };
  await db1
    .insert(patientPushSubscriptions)
    .values({ clerkUserId, ...sub })
    .onConflictDoUpdate({
      target: patientPushSubscriptions.endpoint,
      set: { clerkUserId, p256dh: sub.p256dh, auth: sub.auth },
    });
  return { ok: true };
}

export async function hasPatientSubscription(clerkUserId: string, endpoint: string): Promise<boolean> {
  const [row] = await db1
    .select({ id: patientPushSubscriptions.id })
    .from(patientPushSubscriptions)
    .where(and(eq(patientPushSubscriptions.clerkUserId, clerkUserId), eq(patientPushSubscriptions.endpoint, endpoint)));
  return Boolean(row);
}

/** Only the account's own device: an endpoint of someone else is left alone. */
export async function deletePatientSubscription(clerkUserId: string, endpoint: string): Promise<void> {
  await db1
    .delete(patientPushSubscriptions)
    .where(and(eq(patientPushSubscriptions.clerkUserId, clerkUserId), eq(patientPushSubscriptions.endpoint, endpoint)));
}

/** The accounts that see this Pacient, asked inside the cabinet's own context (0124). */
async function accountsOf(practiceId: string, patientId: string): Promise<string[]> {
  const rows = (await runWithAuditedSystemContext(
    practiceId,
    { action: "patient_account.read", resourceTable: "tier2.patient_account_link", patientId },
    (tx) => tx.execute(sql`select tier2.patient_accounts_to_notify(${patientId}::uuid) as id`),
  )) as unknown as { id: string }[];
  return rows.map((r) => r.id);
}

/**
 * Push to every device of every account that sees this Pacient and keeps
 * push on. Best-effort: never throws, never blocks the e-mail beside it.
 */
export async function notifyPatient(
  input: { practiceId: string; patientId: string; payload: PushPayload },
  sender: PushSender = defaultSender,
): Promise<{ sent: number }> {
  try {
    if (!canSend(sender)) return { sent: 0 };
    const accounts = await accountsOf(input.practiceId, input.patientId);
    if (accounts.length === 0) return { sent: 0 };
    const off = await db1
      .select({ id: patientNotificationPrefs.clerkUserId })
      .from(patientNotificationPrefs)
      .where(and(inArray(patientNotificationPrefs.clerkUserId, accounts), eq(patientNotificationPrefs.push, false)));
    const wanted = accounts.filter((a) => !off.some((o) => o.id === a));
    if (wanted.length === 0) return { sent: 0 };
    const subs = await db1
      .select({ endpoint: patientPushSubscriptions.endpoint, p256dh: patientPushSubscriptions.p256dh, auth: patientPushSubscriptions.auth })
      .from(patientPushSubscriptions)
      .where(inArray(patientPushSubscriptions.clerkUserId, wanted));
    const { sent, dead } = await deliverPush(subs, input.payload, sender);
    if (dead.length > 0) await db1.delete(patientPushSubscriptions).where(inArray(patientPushSubscriptions.endpoint, dead));
    return { sent };
  } catch (err) {
    console.error("[portal push] failed:", err instanceof Error ? err.message : err);
    return { sent: 0 };
  }
}
