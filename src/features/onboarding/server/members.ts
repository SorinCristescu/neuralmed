import { and, eq, inArray, isNull, lte, ne } from "drizzle-orm";

import { checkMemberChange, type MemberChange, type MemberStatus } from "@/features/members/access";
import { countOpenDrafts } from "@/features/onboarding/server/sync";
import type { ClinicalRole } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Context-explicit cores for member management (TASK-030-ish, role-model
// redesign task 6). Kept separate from actions.ts so isolation tests can
// call them directly with a hand-built PracticeContext — the Clerk `auth()`
// wrapper isn't available under vitest.

export type Result = { ok: true } | { ok: false; error: { code: string; message: string } };

// Admins who stay admins: granted with no end date, and not suspended (#178).
// The last-admin rules count only these — a temporary grant lapses.
const permanentAdmin = and(eq(members.isAdmin, true), isNull(members.adminUntil), eq(members.status, "active"));

/** What the action must still do in Clerk after the DB change committed. */
export type MemberChangeEffects = {
  clerkUserId: string;
  /** Set when the admin grant changed: the Clerk org role to mirror. */
  clerkRole?: "org:admin" | "org:member";
  /** Set when the member was just suspended: sign them out everywhere. */
  revokeSessions: boolean;
};

// One edit from Organizație › Membri › „Modifică” (#178): clinical role,
// admin grant (permanent or until a date) and access (Activ/Suspendat), in
// one transaction. The target and the cabinet's permanent admins are locked,
// so two concurrent edits cannot both pass the last-admin rule.
export async function updateMemberForContext(
  ctx: PracticeContext,
  input: { memberId: string; change: MemberChange },
  opts: { isOwner: (m: { clerkUserId: string; demoPersona: string | null }) => boolean; now?: Date },
): Promise<{ ok: true; effects: MemberChangeEffects } | { ok: false; error: { code: string; message: string } }> {
  const now = opts.now ?? new Date();
  return db1.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(members)
      .where(and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)))
      .for("update");
    if (!target) {
      return { ok: false as const, error: { code: "GONE", message: "Membrul nu există în această organizație." } };
    }
    const others = await tx
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.practiceId, ctx.practiceId), permanentAdmin, ne(members.id, target.id)))
      .for("update");

    const { change } = input;
    const check = checkMemberChange({
      caller: { memberId: ctx.memberId, isAdmin: ctx.isAdmin },
      target: {
        id: target.id,
        isOwner: opts.isOwner({ clerkUserId: target.clerkUserId, demoPersona: target.demoPersona }),
        isAdmin: target.isAdmin,
        adminUntil: target.adminUntil,
        status: target.status as MemberStatus,
      },
      change,
      otherPermanentAdmins: others.length,
      now,
    });
    if (!check.ok) return { ok: false as const, error: { code: check.code, message: check.message } };

    const suspending = change.status === "suspended" && target.status !== "suspended";
    // A suspended member keeps no admin grant: they could not use it, and a
    // reactivation should not hand rights back silently.
    const admin = suspending ? { isAdmin: false, until: null } : change.admin;
    const adminChanged =
      !!admin &&
      (admin.isAdmin !== target.isAdmin ||
        (admin.isAdmin ? admin.until : null)?.getTime() !== target.adminUntil?.getTime());

    await tx
      .update(members)
      .set({
        ...(change.clinicalRole
          ? {
              role: change.clinicalRole.role,
              specialty: change.clinicalRole.role === "physician" ? change.clinicalRole.specialty! : null,
            }
          : {}),
        ...(admin ? { isAdmin: admin.isAdmin, adminUntil: admin.isAdmin ? admin.until : null } : {}),
        ...(change.status && change.status !== target.status
          ? { status: change.status, suspendedAt: change.status === "suspended" ? now : null }
          : {}),
      })
      .where(eq(members.id, target.id));

    return {
      ok: true as const,
      effects: {
        clerkUserId: target.clerkUserId,
        ...(adminChanged && admin ? { clerkRole: admin.isAdmin ? ("org:admin" as const) : ("org:member" as const) } : {}),
        revokeSessions: suspending,
      },
    };
  });
}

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
        .where(and(eq(members.practiceId, ctx.practiceId), permanentAdmin, ne(members.id, input.memberId)))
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
      .where(and(eq(members.practiceId, ctx.practiceId), permanentAdmin, ne(members.id, target.id)));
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

// Nightly (#178): temporary admin grants past their date become plain
// membership in the DB, then in Clerk. getPracticeContext already ignores a
// lapsed grant, so this is the cleanup, not the gate. The change rules keep a
// permanent admin in every cabinet, so expiring never leaves one without.
export async function expireTemporaryAdmins(
  now: Date,
  mirror: (m: { clerkOrgId: string; clerkUserId: string }) => Promise<void>,
): Promise<{ expired: number }> {
  const lapsed = await db1
    .update(members)
    .set({ isAdmin: false, adminUntil: null })
    .where(and(eq(members.isAdmin, true), lte(members.adminUntil, now)))
    .returning({ practiceId: members.practiceId, clerkUserId: members.clerkUserId });
  if (lapsed.length === 0) return { expired: 0 };

  const orgs = await db1
    .select({ id: practices.id, clerkOrgId: practices.clerkOrgId })
    .from(practices)
    .where(inArray(practices.id, [...new Set(lapsed.map((m) => m.practiceId))]));
  const orgOf = new Map(orgs.map((p) => [p.id, p.clerkOrgId]));
  for (const m of lapsed) {
    const clerkOrgId = orgOf.get(m.practiceId);
    if (!clerkOrgId) continue;
    try {
      await mirror({ clerkOrgId, clerkUserId: m.clerkUserId });
    } catch (err) {
      console.error("[members] Clerk role mirror after expiry failed:", err instanceof Error ? err.message : err);
    }
  }
  return { expired: lapsed.length };
}
