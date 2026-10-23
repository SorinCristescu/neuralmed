"use server";

import { z } from "zod";

import { confirmPortalIdentity, type ConfirmResult } from "@/features/patients/server/account-link";
import { portalContextFromClerk } from "@/features/portal/server/actions";

// The portal's «Cine sunteți?» (spec #1, D13). The verified contact comes
// from Clerk, never from the form; the form only says which record of the
// family this person is.

const schema = z.object({
  fullName: z.string().trim().min(3).max(120),
  dateOfBirth: z.iso.date(),
});

export async function confirmMyIdentity(
  input: z.infer<typeof schema>,
): Promise<ConfirmResult | { kind: "invalid" }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { kind: "invalid" };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { kind: "none" };
  return confirmPortalIdentity(ctx, parsed.data);
}
