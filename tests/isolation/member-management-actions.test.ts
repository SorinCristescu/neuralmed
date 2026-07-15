import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import {
  setMemberAdminForContext,
  setMemberClinicalRoleForContext,
} from "@/features/onboarding/server/members";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Live-DB proof of the member-management cores (role-model redesign task 6):
// admin-only clinical-role changes (with specialty validation) and the
// last-admin guard on demoting an admin.
describe("member management actions (live DB)", () => {
  async function seed() {
    const s = randomUUID().slice(0, 12);
    const [p] = await db1
      .insert(practices)
      .values({ clerkOrgId: `org_mm_${s}`, name: "Cabinet MM", specialty: "cardiologie" })
      .returning({ id: practices.id });
    const [admin1] = await db1
      .insert(members)
      .values({ practiceId: p.id, clerkUserId: `u_${s}_a1`, isAdmin: true, role: "none", displayName: "Admin 1" })
      .returning({ id: members.id });
    const [admin2] = await db1
      .insert(members)
      .values({ practiceId: p.id, clerkUserId: `u_${s}_a2`, isAdmin: true, role: "none", displayName: "Admin 2" })
      .returning({ id: members.id });
    const [assistant] = await db1
      .insert(members)
      .values({ practiceId: p.id, clerkUserId: `u_${s}_m`, isAdmin: false, role: "assistant", displayName: "Assist" })
      .returning({ id: members.id });

    const adminCtx: PracticeContext = { practiceId: p.id, memberId: admin1.id, isAdmin: true, clinicalRole: "none" };
    return { practiceId: p.id, admin1, admin2, assistant, adminCtx };
  }

  it("setMemberClinicalRole to physician without specialty fails VALIDATION", async () => {
    const { adminCtx, assistant } = await seed();
    const result = await setMemberClinicalRoleForContext(adminCtx, {
      memberId: assistant.id,
      clinicalRole: "physician",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
  });

  it("setMemberClinicalRole to physician with specialty updates the member", async () => {
    const { adminCtx, assistant } = await seed();
    const result = await setMemberClinicalRoleForContext(adminCtx, {
      memberId: assistant.id,
      clinicalRole: "physician",
      specialty: "cardiologie",
    });
    expect(result).toMatchObject({ ok: true });

    const updated = await db1.query.members.findFirst({ where: (m, { eq: is }) => is(m.id, assistant.id) });
    expect(updated?.role).toBe("physician");
    expect(updated?.specialty).toBe("cardiologie");
  });

  it("setMemberAdmin(false) on the only admin is FORBIDDEN (last-admin guard)", async () => {
    const { practiceId, admin1, admin2 } = await seed();
    // Demote admin2 first, leaving admin1 as the sole admin.
    const soleAdminCtx: PracticeContext = { practiceId, memberId: admin1.id, isAdmin: true, clinicalRole: "none" };
    const demoteOther = await setMemberAdminForContext(soleAdminCtx, { memberId: admin2.id, isAdmin: false });
    expect(demoteOther).toMatchObject({ ok: true });

    const demoteSelf = await setMemberAdminForContext(soleAdminCtx, { memberId: admin1.id, isAdmin: false });
    expect(demoteSelf).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("declareSelfPhysician flow: an admin with clinicalRole none becomes admin+physician", async () => {
    const { adminCtx, admin1 } = await seed();
    expect(adminCtx.clinicalRole).toBe("none");
    const result = await setMemberClinicalRoleForContext(adminCtx, {
      memberId: admin1.id,
      clinicalRole: "physician",
      specialty: "cardiologie",
    });
    expect(result).toMatchObject({ ok: true });

    const updated = await db1.query.members.findFirst({ where: (m, { eq: is }) => is(m.id, admin1.id) });
    expect(updated?.role).toBe("physician");
    expect(updated?.isAdmin).toBe(true);
  });
});
