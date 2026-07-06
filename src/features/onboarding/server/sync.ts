import { and, eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Clerk → tier1 sync (TASK-008). Clerk is the identity source of truth;
// tier1.practices/members are the operational mirror every other table
// references. Idempotent upserts — webhooks may arrive more than once or
// out of order.

// Clerk org roles → tier1.members.role. Clerk memberships hold ONE role;
// the composite org:owner (owner-physician: clinical + business permission
// bundles, see .env.example) maps to 'physician' because the owner IS a
// treating physician and tier2 clinical scoping keys off physician rows.
// Business-surface access for owners/admins is enforced by Clerk permission
// checks in the app layer, not by this column.
const ROLE_MAP: Record<string, "physician" | "assistant" | "admin"> = {
  "org:owner": "physician",
  "org:physician": "physician",
  "org:assistant": "assistant",
  "org:admin": "admin",
  // Clerk's built-in fallbacks, in case a member is created before the
  // custom roles exist in the instance.
  "org:member": "assistant",
  admin: "admin",
};

export function mapClerkRole(clerkRole: string) {
  return ROLE_MAP[clerkRole] ?? null;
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
  // Physician specialty — carried on the Clerk invitation's public metadata
  // (merged into the user on accept) and by the onboarding wizard. Never
  // cleared by a sync that doesn't know it (see set below).
  specialty?: string | null;
}) {
  const role = mapClerkRole(params.clerkRole);
  if (!role) {
    // Unknown role: surface loudly rather than guessing a permission level.
    throw new Error(`Unmapped Clerk org role: ${params.clerkRole}`);
  }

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
      role,
      displayName: params.displayName,
      specialty: params.specialty ?? null,
    })
    .onConflictDoUpdate({
      target: [members.practiceId, members.clerkUserId],
      set: {
        role,
        displayName: params.displayName,
        // Only overwrite specialty when this sync actually carries one.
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
