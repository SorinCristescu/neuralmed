import "server-only";

import { and, eq } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { feedback, practices } from "@/lib/db/tier1/schema";

// Structured pilot feedback (TASK-097, vision § User Journey: advocacy is
// harvested, not awaited). Two milestones keyed off practice age; one
// response per member per milestone. Business data only — tier1.

export type Milestone = "day30" | "day90";

const MILESTONE_DAYS: Record<Milestone, number> = { day30: 30, day90: 90 };

export type FeedbackAnswers = {
  keeps: string; // ce funcționează
  missing: string; // ce lipsește
  referral: boolean; // ar recomanda unui coleg
};

// The milestone this member should be prompted for right now, or null.
// Rule: the practice is old enough AND the member hasn't answered it; day90
// supersedes day30 (a member who ignored day30 past day 90 answers day90).
export async function pendingMilestoneForContext(
  ctx: PracticeContext,
): Promise<Milestone | null> {
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { createdAt: true },
  });
  if (!practice) return null;
  const ageDays = (Date.now() - practice.createdAt.getTime()) / 86_400_000;

  const answered = await db1
    .select({ milestone: feedback.milestone })
    .from(feedback)
    .where(
      and(eq(feedback.practiceId, ctx.practiceId), eq(feedback.memberId, ctx.memberId)),
    );
  const done = new Set(answered.map((a) => a.milestone));

  if (ageDays >= MILESTONE_DAYS.day90 && !done.has("day90")) return "day90";
  if (
    ageDays >= MILESTONE_DAYS.day30 &&
    ageDays < MILESTONE_DAYS.day90 &&
    !done.has("day30")
  ) {
    return "day30";
  }
  return null;
}

export async function saveFeedbackForContext(
  ctx: PracticeContext,
  input: { milestone: Milestone; score: number; answers: FeedbackAnswers },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const score = Math.round(input.score);
  if (score < 1 || score > 5) {
    return { ok: false, message: "Scorul trebuie să fie între 1 și 5." };
  }
  await db1
    .insert(feedback)
    .values({
      practiceId: ctx.practiceId,
      memberId: ctx.memberId,
      milestone: input.milestone,
      score,
      answers: {
        keeps: input.answers.keeps.slice(0, 2000),
        missing: input.answers.missing.slice(0, 2000),
        referral: input.answers.referral === true,
      },
    })
    .onConflictDoNothing();
  return { ok: true };
}

// Admin view — the practice's collected responses (case-study pipeline
// feedstock; names resolved for the founder conversation).
export type FeedbackRow = {
  milestone: string;
  score: number;
  answers: FeedbackAnswers;
  memberName: string;
  createdAt: string;
};

export async function listFeedbackForContext(
  ctx: PracticeContext,
): Promise<FeedbackRow[]> {
  const rows = await db1.query.feedback.findMany({
    where: eq(feedback.practiceId, ctx.practiceId),
    orderBy: (f, { desc }) => desc(f.createdAt),
  });
  if (rows.length === 0) return [];
  const names = await db1.query.members.findMany({
    where: (m, { eq: is }) => is(m.practiceId, ctx.practiceId),
    columns: { id: true, displayName: true },
  });
  const nameById = new Map(names.map((m) => [m.id, m.displayName]));
  return rows.map((r) => ({
    milestone: r.milestone,
    score: r.score,
    answers: r.answers as FeedbackAnswers,
    memberName: nameById.get(r.memberId) ?? "necunoscut",
    createdAt: r.createdAt.toISOString(),
  }));
}
