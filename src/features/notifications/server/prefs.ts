import "server-only";

import { eq, inArray } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { notificationPrefs } from "@/lib/db/tier1/schema";
import { mergePrefs } from "@/features/notifications/prefs-schema";
import {
  DEFAULT_PREFS,
  type NotificationPrefs,
  type NotificationType,
} from "@/features/notifications/types";

// Notification preferences store (0054). Non-PHI, member-scoped in code — the
// actions layer only ever passes ctx.memberId, exactly like assistant config.
//
// Deliberately a thin DB layer: every rule (defaults, per-key fallback, the
// non-disableable urgency alert) lives in the pure types module, which is what
// lets the invariants be unit-tested without a database.

export async function getNotificationPrefs(
  memberId: string,
): Promise<NotificationPrefs> {
  const [row] = await db1
    .select({ prefs: notificationPrefs.prefs })
    .from(notificationPrefs)
    .where(eq(notificationPrefs.memberId, memberId))
    .limit(1);
  // No row is the normal case for a member who never opened the settings tab.
  return row ? mergePrefs(row.prefs) : DEFAULT_PREFS;
}

// mergePrefs before the write, not after: what lands in the column is already
// sanitized, so a forged payload cannot persist urgency_triage.inApp = false
// even for the lifetime of one request.
export async function saveNotificationPrefs(
  memberId: string,
  input: unknown,
): Promise<NotificationPrefs> {
  const prefs = mergePrefs(input);
  await db1
    .insert(notificationPrefs)
    .values({ memberId, prefs })
    .onConflictDoUpdate({
      target: notificationPrefs.memberId,
      set: { prefs },
    });
  return prefs;
}

// Push fan-out filter (notify.ts). One query for the whole assignee set —
// tier1 has no RLS, and the caller has already resolved which members are
// entitled to the task. A member with no prefs row keeps the default, so
// nobody silently stops receiving alerts by never visiting the settings tab.
export async function filterMembersWantingPush(
  memberIds: string[],
  type: NotificationType,
): Promise<string[]> {
  if (memberIds.length === 0) return [];
  const rows = await db1
    .select({
      memberId: notificationPrefs.memberId,
      prefs: notificationPrefs.prefs,
    })
    .from(notificationPrefs)
    .where(inArray(notificationPrefs.memberId, memberIds));

  const byId = new Map(rows.map((r) => [r.memberId, mergePrefs(r.prefs)]));
  return memberIds.filter((id) => (byId.get(id) ?? DEFAULT_PREFS)[type].push);
}
