"use server";

import { z } from "zod";

import {
  listFeedbackForContext,
  pendingMilestoneForContext,
  saveFeedbackForContext,
  type FeedbackRow,
  type Milestone,
} from "@/features/feedback/server/feedback";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Feedback actions (TASK-097). Any member answers their own prompts; only
// admins read the collected list.

export async function getPendingFeedbackMilestone(): Promise<Milestone | null> {
  const ctx = await getPracticeContext();
  return pendingMilestoneForContext(ctx);
}

const saveSchema = z.object({
  milestone: z.enum(["day30", "day90"]),
  score: z.number().int().min(1).max(5),
  answers: z.object({
    keeps: z.string().max(2000),
    missing: z.string().max(2000),
    referral: z.boolean(),
  }),
});

export async function saveFeedback(input: z.infer<typeof saveSchema>) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "Date invalide." };
  }
  const ctx = await getPracticeContext();
  return saveFeedbackForContext(ctx, parsed.data);
}

export async function getPracticeFeedback(): Promise<FeedbackRow[] | null> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return null;
  return listFeedbackForContext(ctx);
}
