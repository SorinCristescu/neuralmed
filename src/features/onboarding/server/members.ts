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
  // Count + update run inside one transaction with a row lock (same
  // `.for("update")` idiom as forms/server/actions.ts) so two concurrent
  // demotions can't both pass the count check and leave zero admins — the
  // second transaction blocks until the first commits its update.
  return db1.transaction(async (tx) => {
    if (!input.isAdmin) {
      const others = await tx
        .select({ id: members.id })
        .from(members)
        .where(
          and(
            eq(members.practiceId, ctx.practiceId),
            eq(members.isAdmin, true),
            ne(members.id, input.memberId),
          ),
        )
        .for("update");
      if (others.length === 0) {
        return {
          ok: false,
          error: { code: "FORBIDDEN", message: "Organizația trebuie să aibă cel puțin un administrator." },
        };
      }
    }
    await tx
      .update(members)
      .set({ isAdmin: input.isAdmin })
      .where(and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)));
    return { ok: true };
  });
}
