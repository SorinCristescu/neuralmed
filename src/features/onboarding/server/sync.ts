import { and, eq, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { emitPlatformEvent } from "@/lib/platform/events";

// Clerk → tier1 sync (TASK-008). Clerk is the identity source of truth;
// tier1.practices/members are the operational mirror every other table
// references. Idempotent upserts — webhooks may arrive more than once or
// out of order.

// Clerk keeps only its built-in org roles (org:admin / org:member) — the
// business/admin dimension. It mirrors 1:1 onto tier1.members.is_admin.
// The clinical dimension (role: physician|assistant|none) is NOT known to
// Clerk; it comes from the invitation's publicMetadata.clinicalRole and is
// otherwise preserved across syncs (see upsertMember below).
export function isClerkAdmin(clerkRole: string): boolean {
  return clerkRole === "org:admin";
}

export async function upsertPractice(params: {
  clerkOrgId: string;
  name: string;
}) {
  const rows = await db1
    .insert(practices)
    .values({
      clerkOrgId: params.clerkOrgId,
      name: params.name,
      // Real specialty is set during onboarding (FR-001); NOT NULL in the
      // schema, so seed with a placeholder. It MUST be one of SPECIALTIES:
      // the profile form validates with z.enum(SPECIALTY_VALUES), so the old
      // "general" — which is not in that list — made a brand-new cabinet
      // unable to save its own profile until the specialty was changed.
      specialty: "alta",
    })
    .onConflictDoUpdate({
      target: practices.clerkOrgId,
      set: { name: params.name },
    })
    .returning({ id: practices.id, createdAt: practices.createdAt });

  // Staff nudge on a BRAND-NEW practice (W5 — TASK-115): created within
  // this call ⇒ created_at is seconds old. Best-effort, never blocks sync.
  const created = rows[0] && Date.now() - rows[0].createdAt.getTime() < 30_000;
  if (created) {
    await emitPlatformEvent("cabinet.created", { id: rows[0].id });
    // Platform templates marked «toate cabinetele» (consents, the standard
    // questionnaire) are there from the first booking. Best-effort.
    try {
      const { rolloutAllInto } = await import("@/features/platform/server/rollout");
      await rolloutAllInto(rows[0].id);
    } catch (err) {
      console.error("[sync] template rollout for a new cabinet failed:", err instanceof Error ? err.message : err);
    }
    try {
      const { notifyPlatformStaff } = await import(
        "@/features/platform/server/staffNotify"
      );
      await notifyPlatformStaff({
        title: "NeuralMed HQ",
        body: "Cabinet nou înscris — vezi Clienți.",
        url: "/platform/clients",
      });
    } catch (err) {
      console.error(
        "[sync] staff signup notification failed:",
        err instanceof Error ? err.message : err,
      );
    }
  }
}

export async function upsertMember(params: {
  clerkOrgId: string;
  clerkUserId: string;
  clerkRole: string;
  displayName: string;
  // Clinical function — carried on the Clerk invitation's public metadata
  // (merged into the user on accept), not on the Clerk membership itself.
  // Only present on the invite-accept path; a plain membership webhook
  // (role change, self-heal) must NOT downgrade an existing clinical_role.
  clinicalRole?: "physician" | "assistant" | "receptionist";
  // Physician specialty — carried on the Clerk invitation's public metadata
  // (merged into the user on accept) and by the onboarding wizard. Never
  // cleared by a sync that doesn't know it (see set below).
  specialty?: string | null;
}) {
  const isAdmin = isClerkAdmin(params.clerkRole);

  const practice = await db1.query.practices.findFirst({
    where: eq(practices.clerkOrgId, params.clerkOrgId),
  });
  if (!practice) {
    // organizationMembership.created can outrun organization.created —
    // create the practice shell first (same idempotent path).
    await upsertPractice({ clerkOrgId: params.clerkOrgId, name: params.clerkOrgId });
  }
  const practiceRow =
    practice ??
    (await db1.query.practices.findFirst({
      where: eq(practices.clerkOrgId, params.clerkOrgId),
    }));
  if (!practiceRow) throw new Error("practice upsert failed");

  await db1
    .insert(members)
    .values({
      practiceId: practiceRow.id,
      clerkUserId: params.clerkUserId,
      isAdmin,
      role: params.clinicalRole ?? "none",
      displayName: params.displayName,
      specialty: params.specialty ?? null,
    })
    .onConflictDoUpdate({
      target: [members.practiceId, members.clerkUserId],
      set: {
        isAdmin,
        displayName: params.displayName,
        // Only overwrite clinical_role/specialty when this sync actually
        // carries them (invite path) — a plain membership webhook must not
        // clobber an in-app clinical role change.
        ...(params.clinicalRole ? { role: params.clinicalRole } : {}),
        ...(params.specialty ? { specialty: params.specialty } : {}),
      },
    });
}

// Open clinical work still owned by this member as treating physician:
// in-flight captures, pipelines, and unconfirmed drafts. Confirmed/manual
// notes are closed records (immutable, retained per Law 95/2006) — they
// never block, but OPEN drafts do (PRD § Edge Cases — Billing & platform:
// "drafts remain owned by the physician identity; reassignment not
// allowed; deletion blocked until drafts resolved").
export async function countOpenDrafts(
  practiceId: string,
  memberId: string,
): Promise<number> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "visit.read", resourceTable: "tier2.visits" },
    async (tx) =>
      (await tx.execute(sql`
        select count(*)::int as open from tier2.visits
        where practice_id = ${practiceId}
          and physician_id = ${memberId}
          and status in ('in_progress', 'ended', 'processing', 'draft_ready')
      `)) as unknown as { open: number }[],
  );
  return rows[0]?.open ?? 0;
}

export async function removeMember(params: {
  clerkOrgId: string;
  clerkUserId: string;
}) {
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.clerkOrgId, params.clerkOrgId),
  });
  if (!practice) return;

  // Clinical-work guard (TASK-077): the Clerk membership is already gone —
  // the person can no longer sign in to the org — but the tier1.members row
  // is the identity tier2 drafts hang off (RLS scoping, display names).
  // Deleting it would orphan open clinical work, so the row is RETAINED
  // until the drafts are resolved; the in-app removal action refuses
  // earlier, with the count, before touching Clerk.
  const member = await db1.query.members.findFirst({
    where: and(
      eq(members.practiceId, practice.id),
      eq(members.clerkUserId, params.clerkUserId),
    ),
  });
  if (!member) return;

  const open = await countOpenDrafts(practice.id, member.id);
  if (open > 0) {
    console.warn(
      `[sync] member ${member.id} removed from Clerk with ${open} open draft(s) — tier1 row retained`,
    );
    // Strip business access; the clinical identity stays for the drafts.
    await db1
      .update(members)
      .set({ isAdmin: false })
      .where(eq(members.id, member.id));
    return;
  }

  await db1.delete(members).where(eq(members.id, member.id));
}
