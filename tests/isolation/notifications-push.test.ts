import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  isAllowedPushEndpoint,
  saveSubscription,
  sendPushToMembers,
} from "@/features/notifications/server/push";
import { filterMembersWantingPush } from "@/features/notifications/server/prefs";
import { mergePrefs } from "@/features/notifications/prefs-schema";
import { db1 } from "@/lib/db/tier1/client";
import {
  members,
  notificationPrefs,
  practices,
  pushSubscriptions,
} from "@/lib/db/tier1/schema";

// TASK-063 (CI-blocking, live DB): Web Push subscription storage + the
// content-minimal send path. The VAPID transport is faked (no network, no
// real keys); the DB-facing behavior — targeting the right members, pruning
// dead endpoints — is exercised for real.

async function seedMembers() {
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_push_${randomUUID().slice(0, 12)}`, name: "Cabinet Push", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mk = async (role: "physician" | "assistant") => {
    const [m] = await db1
      .insert(members)
      .values({
        practiceId: practice.id,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role,
        displayName: role === "physician" ? "Dr. Push" : "Asist. Push",
      })
      .returning({ id: members.id });
    return m.id;
  };
  return { practiceId: practice.id, physicianId: await mk("physician"), assistantId: await mk("assistant") };
}

const sub = (endpoint: string) => ({ endpoint, p256dh: "p256key", auth: "authkey" });

describe("web push subscriptions + send (TASK-063)", () => {
  it("saves a subscription and re-points the endpoint on re-subscribe", async () => {
    const s = await seedMembers();
    const endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
    await saveSubscription(s.physicianId, sub(endpoint));
    let rows = await db1
      .select({ memberId: pushSubscriptions.memberId, auth: pushSubscriptions.auth })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint));
    expect(rows).toHaveLength(1);
    expect(rows[0].memberId).toBe(s.physicianId);

    // Re-subscribe the same endpoint under the assistant with new keys.
    await saveSubscription(s.assistantId, { endpoint, p256dh: "p256key", auth: "newauth" });
    rows = await db1
      .select({ memberId: pushSubscriptions.memberId, auth: pushSubscriptions.auth })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint));
    expect(rows).toHaveLength(1); // unique endpoint → upsert, not duplicate
    expect(rows[0].memberId).toBe(s.assistantId);
    expect(rows[0].auth).toBe("newauth");
  });

  it("sends only to the targeted members' endpoints", async () => {
    const s = await seedMembers();
    const docEndpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
    const asstEndpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
    await saveSubscription(s.physicianId, sub(docEndpoint));
    await saveSubscription(s.assistantId, sub(asstEndpoint));

    const hit: string[] = [];
    const fakeSender = async (target: { endpoint: string }) => {
      hit.push(target.endpoint);
      return { statusCode: 201 };
    };
    const res = await sendPushToMembers([s.physicianId], { title: "T", body: "B", url: "/notifications" }, fakeSender);
    expect(res.sent).toBe(1);
    expect(hit).toEqual([docEndpoint]); // never the assistant's endpoint
  });

  it("prunes endpoints the push service reports gone (410)", async () => {
    const s = await seedMembers();
    const endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
    await saveSubscription(s.physicianId, sub(endpoint));

    const goneSender = async () => {
      throw { statusCode: 410 };
    };
    const res = await sendPushToMembers([s.physicianId], { title: "T", body: "B", url: "/x" }, goneSender);
    expect(res.sent).toBe(0);
    const rows = await db1
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint));
    expect(rows).toHaveLength(0); // dead subscription removed
  });

  it("empty member list sends nothing", async () => {
    const res = await sendPushToMembers([], { title: "T", body: "B", url: "/x" }, async () => ({ statusCode: 201 }));
    expect(res).toEqual({ sent: 0 });
  });

  it("drops members who turned push off for that type, keeps the rest", async () => {
    const s = await seedMembers();
    // The assistant opted out of push for reception handoffs; the physician
    // never opened the settings tab at all and so has no prefs row.
    await db1.insert(notificationPrefs).values({
      memberId: s.assistantId,
      prefs: mergePrefs({
        reception_handoff: { inApp: true, push: false, spoken: false },
      }),
    });

    const kept = await filterMembersWantingPush(
      [s.physicianId, s.assistantId],
      "reception_handoff",
    );
    // No row must mean "still receives" — nobody goes silent by never having
    // visited the settings tab.
    expect(kept).toEqual([s.physicianId]);

    // A type the assistant did NOT opt out of still reaches them.
    expect(
      await filterMembersWantingPush([s.assistantId], "urgency_triage"),
    ).toEqual([s.assistantId]);
  });

  it("rejects SSRF-shaped endpoints (only real push hosts over HTTPS)", async () => {
    // Allowed: the browser push services.
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isAllowedPushEndpoint("https://a.push.services.mozilla.com/x")).toBe(true);
    expect(isAllowedPushEndpoint("https://x.notify.windows.com/y")).toBe(true);
    // Rejected: internal hosts, metadata, http, and lookalike domains.
    expect(isAllowedPushEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(isAllowedPushEndpoint("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedPushEndpoint("https://localhost/x")).toBe(false);
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com.evil.com/x")).toBe(false);
    expect(isAllowedPushEndpoint("not a url")).toBe(false);

    // saveSubscription refuses a disallowed endpoint (defense in depth).
    const s = await seedMembers();
    await expect(
      saveSubscription(s.physicianId, sub("https://169.254.169.254/hook")),
    ).rejects.toThrow(/not allowed/);
  });
});
