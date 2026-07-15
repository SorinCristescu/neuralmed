import { and, eq, ne } from "drizzle-orm";

import type { ClinicalRole } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";

// Context-explicit cores for member management (TASK-030-ish, role-model
// redesign task 6). Kept separate from actions.ts so isolation tests can
// call them directly with a hand-built PracticeContext — the Clerk `auth()`
// wrapper isn't available under vitest.

export type Result = { ok: true } | { ok: false; error: { code: string; message: string } };

export async function setMemberClinicalRoleForContext(
  ctx: PracticeContext,
  input: { memberId: string; clinicalRole: ClinicalRole; specialty?: string },
): Promise<Result> {
  if (input.clinicalRole === "physician" && !input.specialty) {
    return { ok: false, error: { code: "VALIDATION", message: "Specialitatea este obligatorie pentru medici." } };
  }
  await db1
    .update(members)
    .set({
      role: input.clinicalRole,
      specialty: input.clinicalRole === "physician" ? input.specialty! : null,
    })
    .where(and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)));
  return { ok: true };
}

// Last-admin guard: block removing the final admin of a practice.
export async function setMemberAdminForContext(
  ctx: PracticeContext,
  input: { memberId: string; isAdmin: boolean },
): Promise<Result> {
  if (!input.isAdmin) {
    const others = await db1.query.members.findMany({
      where: and(
        eq(members.practiceId, ctx.practiceId),
        eq(members.isAdmin, true),
        ne(members.id, input.memberId),
      ),
    });
    if (others.length === 0) {
      return {
        ok: false,
        error: { code: "FORBIDDEN", message: "Organizația trebuie să aibă cel puțin un administrator." },
      };
    }
  }
  await db1
    .update(members)
    .set({ isAdmin: input.isAdmin })
    .where(and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)));
  return { ok: true };
}
