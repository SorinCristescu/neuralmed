import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import {
  createSystemTask,
  listOpenTasksForContext,
} from "@/features/tasks/server/tasks";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Live-DB proof that the 2D PracticeContext (isAdmin + clinicalRole) and the
// session setter that derives app.member_role/app.is_admin from it actually
// drive real RLS decisions (tier2.tasks, migration 0019). tier2.patients RLS
// is registrar/practice-scoped, not role-scoped, so it can't demonstrate this
// — tasks is the table whose RLS was reworked for the two dimensions.
describe("session context 2D (live DB)", () => {
  it("clinicalRole gates physician-scoped tasks; isAdmin gates assistant-scoped tasks", async () => {
    const s = randomUUID().slice(0, 12);
    const [p] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_ctx_${s}`,
        name: "Cabinet Ctx",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    const [admin] = await db1
      .insert(members)
      .values({
        practiceId: p.id,
        clerkUserId: `u_${s}_a`,
        isAdmin: true,
        role: "none",
        displayName: "Admin",
      })
      .returning({ id: members.id });
    const [doc] = await db1
      .insert(members)
      .values({
        practiceId: p.id,
        clerkUserId: `u_${s}_d`,
        isAdmin: false,
        role: "physician",
        specialty: "cardiologie",
        displayName: "Dr X",
      })
      .returning({ id: members.id });

    const adminCtx: PracticeContext = {
      practiceId: p.id,
      memberId: admin.id,
      isAdmin: true,
      clinicalRole: "none",
    };
    const docCtx: PracticeContext = {
      practiceId: p.id,
      memberId: doc.id,
      isAdmin: false,
      clinicalRole: "physician",
    };

    const { taskId: physicianTaskId } = await createSystemTask({
      practiceId: p.id,
      assigneeRole: "physician",
      physicianId: doc.id,
      source: "followup_urgent",
      detail: { note: "session-context-2d physician task" },
    });
    const { taskId: assistantTaskId } = await createSystemTask({
      practiceId: p.id,
      assigneeRole: "assistant",
      source: "urgency_triage",
      detail: { note: "session-context-2d assistant task" },
    });

    const visible = async (ctx: PracticeContext, taskId: string) =>
      (await listOpenTasksForContext(ctx)).some((t) => t.id === taskId);

    // clinicalRole="none" (pure admin) has no clinical/physician access,
    // even though the same member IS admin.
    expect(await visible(adminCtx, physicianTaskId)).toBe(false);
    // clinicalRole="physician" sees their own physician-scoped task.
    expect(await visible(docCtx, physicianTaskId)).toBe(true);

    // isAdmin=true grants the assistant-scoped surface (app.is_admin='true'),
    // even though clinicalRole is "none".
    expect(await visible(adminCtx, assistantTaskId)).toBe(true);
    // A pure physician (clinicalRole="physician", isAdmin=false) has no
    // assistant-scoped access.
    expect(await visible(docCtx, assistantTaskId)).toBe(false);
  });
});
