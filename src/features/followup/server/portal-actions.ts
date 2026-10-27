"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { answerPortalFollowup, type FollowupAnswerResult } from "@/features/followup/server/portal";
import { portalContextFromClerk } from "@/features/portal/server/actions";

// The follow-up answered in the portal (ticket #93).
//
// 🔴 The boundary (see declaration-actions.ts): no context is taken. The
// account comes from the verified Clerk session; portal.ts answers only a
// follow-up of one of its own Pacienți, still waiting, once.

export async function answerMyFollowup(input: { followupId: string; values: unknown }): Promise<FollowupAnswerResult> {
  const id = z.uuid().safeParse(input.followupId);
  if (!id.success) return { ok: false, error: "not_found" };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false, error: "not_found" };
  const result = await answerPortalFollowup(ctx, { followupId: id.data, values: input.values });
  if (result.ok) revalidatePath("/portal", "layout");
  return result;
}
