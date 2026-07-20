import "server-only";

import { eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import type { Tier } from "@/features/billing/server/stripe";

// Tier + account-health gating (TASK-065, PRD §10). subscription_tier decides
// which features EXIST (scribe → professional+, phone fallback → premium);
// billing_status decides whether AI features are USABLE right now (read-only
// grace turns AI off while data + exports stay up). Both are pure over the
// practice row so the policy is unit-testable.

const RANK: Record<Tier, number> = { starter: 0, professional: 1, premium: 2 };

export type BillingStatus = "active" | "past_due" | "grace";

export type TierGate =
  | { ok: true }
  | { ok: false; reason: "upgrade_required" | "read_only" };

// past_due keeps AI on (it's the warning window); grace is read-only (AI off).
export function isReadOnly(status: BillingStatus): boolean {
  return status === "grace";
}

export function evaluateTierGate(
  practice: { tier: string; status: BillingStatus },
  minTier: Tier,
): TierGate {
  // Read-only grace blocks every AI feature regardless of tier.
  if (isReadOnly(practice.status)) return { ok: false, reason: "read_only" };
  const have = RANK[practice.tier as Tier] ?? 0;
  if (have < RANK[minTier]) return { ok: false, reason: "upgrade_required" };
  return { ok: true };
}

// Server-action guard: load the practice's tier + status and evaluate. Reads
// tier1 only. Callers gate an AI feature on `(await requireTier(id, t)).ok`.
export async function requireTier(
  practiceId: string,
  minTier: Tier,
): Promise<TierGate> {
  const [row] = await db1
    .select({
      tier: practices.subscriptionTier,
      status: practices.billingStatus,
    })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  if (!row) return { ok: false, reason: "upgrade_required" };
  return evaluateTierGate(
    { tier: row.tier, status: row.status as BillingStatus },
    minTier,
  );
}
