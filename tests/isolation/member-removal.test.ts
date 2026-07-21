import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { removeTeamMemberForContext } from "@/features/onboarding/server/members";
import { countOpenDrafts, removeMember } from "@/features/onboarding/server/sync";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  members,
  practices,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// TASK-077 — PRD § Edge Cases (Billing & platform): "Practice deletes a
// team member with open drafts → drafts remain owned by the physician
// identity; reassignment not allowed; admin sees count, blocked from
// deletion until drafts resolved." Two layers under test: the in-app
// removal action (refuses with the count BEFORE touching Clerk) and the
// Clerk-webhook sync (retains the tier1 identity row if a dashboard-side
// deletion arrives anyway).

const clerkOrgId = `org_test_${randomUUID().slice(0, 12)}`;
const adminClerkId = `user_${randomUUID().slice(0, 12)}`;
const drClerkId = `user_${randomUUID().slice(0, 12)}`;
const patientId = randomUUID();

let practiceId = "";
let adminId = "";
let drId = "";
let versionId = "";
let visitId = "";

const adminCtx = (): PracticeContext => ({
  practiceId,
  memberId: adminId,
  isAdmin: true,
  clinicalRole: "none",
});

const drCtx = (): PracticeContext => ({
  practiceId,
  memberId: drId,
  isAdmin: false,
  clinicalRole: "physician",
});

describe("member removal drafts guard", () => {
  it("seeds a practice with an admin, a physician, and one OPEN visit", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({ clerkOrgId, name: "Cabinet Test Eliminare", specialty: "general" })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const [admin] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: adminClerkId,
        role: "none",
        isAdmin: true,
        displayName: "Admin Test",
      })
      .returning({ id: members.id });
    adminId = admin.id;

    const [dr] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: drClerkId,
        role: "physician",
        isAdmin: false,
        displayName: "Dr. Plecare",
        specialty: "general",
      })
      .returning({ id: members.id });
    drId = dr.id;

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă eliminare",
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
    versionId = v1.id;

    visitId = randomUUID();
    await runWithPracticeContext(drCtx(), (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Pacient Eliminare', ${practiceId})
      `),
    );
    await runWithPracticeContext(drCtx(), (tx) =>
      tx.execute(sql`
        insert into tier2.visits
          (id, practice_id, patient_id, physician_id,
           note_template_version_id, status)
        values (${visitId}, ${practiceId}, ${patientId}, ${drId},
                ${versionId}, 'draft_ready')
      `),
    );
    expect(await countOpenDrafts(practiceId, drId)).toBe(1);
  });

  it("REMOVAL IS BLOCKED while the physician owns an open draft — count surfaced, Clerk untouched", async () => {
    let clerkCalled = false;
    const result = await removeTeamMemberForContext(
      adminCtx(),
      { memberId: drId },
      async () => {
        clerkCalled = true;
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("CONFLICT");
      expect(result.error.message).toContain("1 vizită nefinalizată");
      expect("openDrafts" in result && result.openDrafts).toBe(1);
    }
    expect(clerkCalled).toBe(false);
  });

  it("a webhook-side deletion with open drafts RETAINS the identity row (access stripped)", async () => {
    await removeMember({ clerkOrgId, clerkUserId: drClerkId });
    const row = await db1.query.members.findFirst({
      where: and(eq(members.practiceId, practiceId), eq(members.clerkUserId, drClerkId)),
    });
    expect(row).toBeTruthy();
    expect(row?.isAdmin).toBe(false);
  });

  it("guards: non-admin caller, self-removal, and last-admin are all refused", async () => {
    const asDr = await removeTeamMemberForContext(drCtx(), { memberId: adminId }, async () => {
      throw new Error("must not reach Clerk");
    });
    expect(asDr.ok).toBe(false);
    if (!asDr.ok) expect(asDr.error.code).toBe("FORBIDDEN");

    const self = await removeTeamMemberForContext(adminCtx(), { memberId: adminId }, async () => {
      throw new Error("must not reach Clerk");
    });
    expect(self.ok).toBe(false);

    // adminId is the practice's SOLE admin: another admin-capable caller
    // (context flags are what the action trusts) must still be refused.
    const lastAdmin = await removeTeamMemberForContext(
      { ...adminCtx(), memberId: randomUUID() },
      { memberId: adminId },
      async () => {
        throw new Error("must not reach Clerk");
      },
    );
    expect(lastAdmin.ok).toBe(false);
    if (!lastAdmin.ok) {
      expect(lastAdmin.error.message).toContain("cel puțin un administrator");
    }
  });

  it("once the draft is resolved, removal proceeds and the webhook clears the row", async () => {
    await runWithPracticeContext(drCtx(), (tx) =>
      tx.execute(sql`
        update tier2.visits set status = 'confirmed' where id = ${visitId}
      `),
    );
    expect(await countOpenDrafts(practiceId, drId)).toBe(0);

    let clerkDeleted = "";
    const result = await removeTeamMemberForContext(
      adminCtx(),
      { memberId: drId },
      async (clerkUserId) => {
        clerkDeleted = clerkUserId;
      },
    );
    expect(result.ok).toBe(true);
    expect(clerkDeleted).toBe(drClerkId);

    // The Clerk webhook then lands — no open drafts, so the row goes away.
    await removeMember({ clerkOrgId, clerkUserId: drClerkId });
    const row = await db1.query.members.findFirst({
      where: and(eq(members.practiceId, practiceId), eq(members.clerkUserId, drClerkId)),
    });
    expect(row).toBeUndefined();
  });
});
