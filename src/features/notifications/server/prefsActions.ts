"use server";

import { canMessage, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import {
  getNotificationPrefs,
  saveNotificationPrefs,
} from "@/features/notifications/server/prefs";
import type { NotificationPrefs } from "@/features/notifications/types";

// Notification settings request wrappers. Strictly self-scoped: the memberId
// is ALWAYS the caller's own, so a member can never read or write a
// colleague's routing. No role gate — unlike the assistant, every member has
// notifications; the physician flag only tells the form whether to show the
// review-queue row, and canMessage the Mesaje row.

export async function getMyNotificationPrefs(): Promise<{
  prefs: NotificationPrefs;
  isPhysician: boolean;
  canMessage: boolean;
  /** Forms completed by patients reach everyone but a Recepție-only member (0142). */
  seesForms: boolean;
}> {
  const ctx = await getPracticeContext();
  return {
    prefs: await getNotificationPrefs(ctx.memberId),
    isPhysician: isPhysician(ctx),
    canMessage: canMessage(ctx),
    seesForms: ctx.isAdmin || ctx.clinicalRole !== "receptionist",
  };
}

// `input` is unknown by design: mergePrefs (inside saveNotificationPrefs) IS
// the validator and can only ever produce a valid, invariant-respecting
// object, so there is no invalid-input branch to report.
export async function saveMyNotificationPrefs(
  input: unknown,
): Promise<{ ok: true; prefs: NotificationPrefs }> {
  const ctx = await getPracticeContext();
  const prefs = await saveNotificationPrefs(ctx.memberId, input);
  return { ok: true, prefs };
}
