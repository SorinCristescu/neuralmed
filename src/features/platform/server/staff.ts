"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";
import { platformStaff } from "@/lib/db/tier1/schema";

export type StaffErrorCode = "FORBIDDEN" | "VALIDATION" | "CONFLICT";
export type StaffResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: { code: StaffErrorCode; message: string } };

function fail(code: StaffErrorCode, message: string): StaffResult<never> {
  return { ok: false, error: { code, message } };
}

const PLATFORM_ROLES = ["marketer", "sales", "financial"] as const;

async function requireSuperAdmin() {
  const ctx = await getPlatformContext();
  return ctx?.isSuperAdmin ? ctx : null;
}

export type StaffRow = {
  id: string;
  email: string;
  platformRole: string;
  status: string;
  clerkUserId: string | null;
  createdAt: Date;
};

export async function listStaff(): Promise<StaffResult<StaffRow[]>> {
  const admin = await requireSuperAdmin();
  if (!admin) return fail("FORBIDDEN", "Doar super-adminul poate vedea echipa platformei.");
  const rows = await db1
    .select({
      id: platformStaff.id,
      email: platformStaff.email,
      platformRole: platformStaff.platformRole,
      status: platformStaff.status,
      clerkUserId: platformStaff.clerkUserId,
      createdAt: platformStaff.createdAt,
    })
    .from(platformStaff)
    .orderBy(platformStaff.createdAt);
  return { ok: true, data: rows };
}

const inviteSchema = z.object({
  email: z.email("Adresa de email nu este validă."),
  platformRole: z.enum(PLATFORM_ROLES),
});

export async function inviteStaff(
  params: z.infer<typeof inviteSchema>,
): Promise<StaffResult<{ email: string; status: string }>> {
  const parsed = inviteSchema.safeParse(params);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  const admin = await requireSuperAdmin();
  if (!admin) return fail("FORBIDDEN", "Doar super-adminul poate invita membri.");

  const email = parsed.data.email.toLowerCase();
  const clerk = await clerkClient();

  // If the person already has a Clerk account, bind immediately; otherwise
  // create an application invitation and a pending row that self-heals on
  // first sign-in (getPlatformContext).
  const existing = await clerk.users.getUserList({ emailAddress: [email] });
  const existingUser = existing.data[0];

  try {
    if (existingUser) {
      await db1.insert(platformStaff).values({
        clerkUserId: existingUser.id,
        email,
        platformRole: parsed.data.platformRole,
        status: "active",
        invitedBy: admin.clerkUserId,
      });
      return { ok: true, data: { email, status: "active" } };
    }

    // Create the Clerk invitation FIRST — if it throws (already invited /
    // transient), we return without leaving an orphaned staff row that would
    // then block every retry on the email-unique constraint.
    await clerk.invitations.createInvitation({
      emailAddress: email,
      publicMetadata: { platformRole: parsed.data.platformRole },
    });
    await db1.insert(platformStaff).values({
      email,
      platformRole: parsed.data.platformRole,
      status: "invited",
      invitedBy: admin.clerkUserId,
    });
    return { ok: true, data: { email, status: "invited" } };
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/duplicate|unique/i.test(message)) {
      return fail("CONFLICT", "Această adresă este deja invitată.");
    }
    return fail("CONFLICT", "Invitația nu a putut fi trimisă.");
  }
}

const setRoleSchema = z.object({
  staffId: z.uuid(),
  platformRole: z.enum(PLATFORM_ROLES),
});

export async function setStaffRole(
  params: z.infer<typeof setRoleSchema>,
): Promise<StaffResult> {
  const parsed = setRoleSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const admin = await requireSuperAdmin();
  if (!admin) return fail("FORBIDDEN", "Doar super-adminul poate schimba rolurile.");
  await db1
    .update(platformStaff)
    .set({ platformRole: parsed.data.platformRole })
    .where(eq(platformStaff.id, parsed.data.staffId));
  return { ok: true, data: undefined };
}

const suspendSchema = z.object({
  staffId: z.uuid(),
  suspended: z.boolean(),
});

export async function setStaffSuspended(
  params: z.infer<typeof suspendSchema>,
): Promise<StaffResult> {
  const parsed = suspendSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const admin = await requireSuperAdmin();
  if (!admin) return fail("FORBIDDEN", "Doar super-adminul poate suspenda membri.");
  await db1
    .update(platformStaff)
    .set({ status: parsed.data.suspended ? "suspended" : "active" })
    .where(eq(platformStaff.id, parsed.data.staffId));
  return { ok: true, data: undefined };
}
