import { and, eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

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
  await db1
    .insert(practices)
    .values({
      clerkOrgId: params.clerkOrgId,
      name: params.name,
      // Real specialty is set during onboarding (FR-001); NOT NULL in the
      // schema, so seed with the generic placeholder.
      specialty: "general",
    })
    .onConflictDoUpdate({
      target: practices.clerkOrgId,
      set: { name: params.name },
    });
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
  clinicalRole?: "physician" | "assistant";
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

export async function removeMember(params: {
  clerkOrgId: string;
  clerkUserId: string;
}) {
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.clerkOrgId, params.clerkOrgId),
  });
  if (!practice) return;
  await db1
    .delete(members)
    .where(
      and(
        eq(members.practiceId, practice.id),
        eq(members.clerkUserId, params.clerkUserId),
      ),
    );
}
