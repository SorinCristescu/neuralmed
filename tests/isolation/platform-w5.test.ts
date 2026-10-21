import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runPlatformRollup } from "@/inngest/platform-rollup";
import {
  createDemoBooking,
  demoFloodCheck,
  listDemoBookings,
} from "@/features/platform/server/demo";
import {
  notifyPlatformStaff,
  saveStaffSubscription,
} from "@/features/platform/server/staffNotify";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTargets,
  formTemplates,
  formTemplateVersions,
  members,
  platformDailyStats,
  platformPushSubscriptions,
  practices,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// W5: the nightly rollup moves COUNTS only (tier2 → tier1), staff push
// respects the endpoint allowlist, and demo bookings link to campaign
// targets + flood-guard.

const drId = randomUUID();
const patientId = randomUUID();
const staffClerk = `user_staff_${randomUUID().slice(0, 8)}`;

let practiceId = "";

const ctx = (): PracticeContext => ({
  practiceId,
  memberId: drId,
  isAdmin: false,
  clinicalRole: "physician",
});

describe("platform W5", () => {
  it("seeds a practice with a note confirmed YESTERDAY", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test W5",
        specialty: "general",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    await db1.insert(members).values({
      id: drId,
      practiceId,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. W5",
      specialty: "general",
    });

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă W5",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    const [v1] = await db1
      .insert(formTemplateVersions)
      .values({
        templateId: template.id,
        version: 1,
        schema: { title: "v1", locale: "ro", fields: [] },
        publishedAt: new Date(),
      })
      .returning({ id: formTemplateVersions.id });

    await runWithPracticeContext(ctx(), async (tx) => {
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Pacient W5', ${practiceId})
      `);
      const visitId = randomUUID();
      await tx.execute(sql`
        insert into tier2.visits
          (id, practice_id, patient_id, physician_id, note_template_version_id, status)
        values (${visitId}, ${practiceId}, ${patientId}, ${drId}, ${v1.id}, 'confirmed')
      `);
      await tx.execute(sql`
        insert into tier2.notes
          (visit_id, practice_id, physician_id, patient_id, template_version_id,
           fields, confirmed_by, confirmed_at)
        values (${visitId}, ${practiceId}, ${drId}, ${patientId}, ${v1.id},
                '{}'::jsonb, ${drId}, now() - interval '1 day')
      `);
    });
    expect(practiceId).toBeTruthy();
  });

  it("ROLLUP lands yesterday's confirmed-note count in tier1 — and is idempotent", async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const result = await runPlatformRollup(yesterday, { practiceIds: [practiceId] });
    expect(result.practices).toBe(1);

    const [row] = await db1
      .select()
      .from(platformDailyStats)
      .where(
        and(
          eq(platformDailyStats.practiceId, practiceId),
          eq(platformDailyStats.day, yesterday),
        ),
      );
    expect(row?.confirmedNotes).toBe(1);

    // Re-run upserts, never duplicates.
    await runPlatformRollup(yesterday, { practiceIds: [practiceId] });
    const rows = await db1
      .select()
      .from(platformDailyStats)
      .where(eq(platformDailyStats.practiceId, practiceId));
    expect(rows).toHaveLength(1);
  });

  it("staff push: allowlisted endpoints only; injectable sender receives the payload", async () => {
    const bad = await saveStaffSubscription(staffClerk, {
      endpoint: "https://evil.example.com/push",
      p256dh: "k",
      auth: "a",
    });
    expect(bad.ok).toBe(false);

    const endpoint = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
    const good = await saveStaffSubscription(staffClerk, {
      endpoint,
      p256dh: "k",
      auth: "a",
    });
    expect(good.ok).toBe(true);

    const seen: string[] = [];
    const result = await notifyPlatformStaff(
      { title: "NeuralMed HQ", body: "Test", url: "/clients" },
      async (sub, payload) => {
        if (sub.endpoint === endpoint) seen.push(payload);
        return {};
      },
    );
    expect(result.sent).toBeGreaterThanOrEqual(1);
    expect(seen.some((p) => JSON.parse(p).body === "Test")).toBe(true);

    await db1
      .delete(platformPushSubscriptions)
      .where(eq(platformPushSubscriptions.endpoint, endpoint));
  });

  it("demo bookings link to a matching campaign target and flood-guard by email", async () => {
    const name = `Cabinet Demo ${randomUUID().slice(0, 6)}`;
    await db1.insert(cabinetTargets).values({
      denumire: name,
      cui: String(Math.floor(10000000 + Math.random() * 89_999_999)),
      sursa: "manual",
    });

    const email = `demo-${randomUUID().slice(0, 8)}@test.ro`;
    await createDemoBooking({
      practiceName: name,
      contactName: "Dr. Interesat",
      email,
      phone: null,
      address: null,
      city: "București",
      demoType: "online",
      preferredDates: ["2099-01-05", "2099-01-06"],
      preferredSlots: ["09-12"],
      message: null,
    });

    const list = await listDemoBookings();
    const mine = list.find((r) => r.email === email);
    expect(mine?.linkedToCampaign).toBe(true);
    expect(mine?.status).toBe("new");
    expect(mine?.preferredDates).toEqual(["2099-01-05", "2099-01-06"]);

    // Flood guard: 3 requests/day per email.
    await createDemoBooking({ practiceName: name, contactName: "X", email, phone: null, address: null, city: null, demoType: "link", preferredDates: [], preferredSlots: [], message: null });
    await createDemoBooking({ practiceName: name, contactName: "X", email, phone: null, address: null, city: null, demoType: "link", preferredDates: [], preferredSlots: [], message: null });
    expect(await demoFloodCheck(email)).toBe(false);
    expect(await demoFloodCheck(`altul-${email}`)).toBe(true);
  });
});
