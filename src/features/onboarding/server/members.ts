import { and, eq, ne } from "drizzle-orm";

import { countOpenDrafts } from "@/features/onboarding/server/sync";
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

// Remove a team member (TASK-077 — closes the removal path deferred in the
// role redesign). Guards, in order: admin caller · no self-removal · the
// last-admin rule · the open-drafts block (PRD § Edge Cases — Billing &
// platform: "admin sees count, blocked from deletion until drafts
// resolved"; clinical responsibility is individual, so drafts are never
// reassigned). Only then is the Clerk membership deleted — the injected
// `deleteClerkMembership` seam keeps this testable; the Clerk webhook's
// removeMember sync (with its own defense-in-depth drafts guard) clears
// the tier1 row.
export async function removeTeamMemberForContext(
  ctx: PracticeContext,
  input: { memberId: string },
  deleteClerkMembership: (clerkUserId: string) => Promise<void>,
): Promise<Result | { ok: false; error: { code: string; message: string }; openDrafts: number }> {
  if (!ctx.isAdmin) {
    return { ok: false, error: { code: "FORBIDDEN", message: "Doar administratorul poate elimina membri." } };
  }
  if (input.memberId === ctx.memberId) {
    return { ok: false, error: { code: "FORBIDDEN", message: "Nu vă puteți elimina propriul cont." } };
  }

  const target = await db1.query.members.findFirst({
    where: and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)),
  });
  if (!target) {
    return { ok: false, error: { code: "GONE", message: "Membrul nu există în această organizație." } };
  }

  if (target.isAdmin) {
    const others = await db1
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.practiceId, ctx.practiceId),
          eq(members.isAdmin, true),
          ne(members.id, target.id),
        ),
      );
    if (others.length === 0) {
      return { ok: false, error: { code: "FORBIDDEN", message: "Organizația trebuie să aibă cel puțin un administrator." } };
    }
  }

  const openDrafts = await countOpenDrafts(ctx.practiceId, target.id);
  if (openDrafts > 0) {
    return {
      ok: false,
      error: {
        code: "CONFLICT",
        message: `${target.displayName} are ${openDrafts} ${openDrafts === 1 ? "vizită nefinalizată" : "vizite nefinalizate"} (schițe în lucru). Finalizați sau documentați-le manual, apoi reîncercați eliminarea.`,
      },
      openDrafts,
    };
  }

  await deleteClerkMembership(target.clerkUserId);
  return { ok: true };
}
