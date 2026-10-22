import "server-only";

import { and, eq } from "drizzle-orm";

import {
  TIER_ORDER,
  type CheckoutSessionLike,
  type Tier,
} from "@/features/billing/server/stripe";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { emitPlatformEvent } from "@/lib/platform/events";

// Onboarding activation (docs/plans/stripe-onboarding.md). A practice leaves
// the wizard's last step ('billing') for 'active' only once Stripe has
// started its subscription. Two paths reach this, whichever comes first:
// the admin's return to /onboarding?session_id=… and the
// checkout.session.completed webhook. The state change is a conditional
// UPDATE, so the second caller is a no-op and onboarding.completed fires once.

export type OnboardingSessionCheck =
  | {
      ok: true;
      practiceId: string;
      tier: Tier;
      customerId: string | null;
      subscriptionId: string;
    }
  | {
      ok: false;
      reason:
        | "not_onboarding"
        | "wrong_practice"
        | "not_complete"
        | "no_subscription"
        | "subscription_not_started";
    };

// A subscription the cabinet may use: in its free trial, or already paying.
const STARTED = new Set(["trialing", "active"]);

// Pure: is this Checkout Session a finished onboarding subscription, and for
// which practice? `expectedPracticeId` binds the return path to the caller's
// own cabinet; the webhook trusts the signed payload's metadata instead.
export function checkOnboardingSession(
  session: CheckoutSessionLike,
  expectedPracticeId?: string,
): OnboardingSessionCheck {
  const meta = session.metadata ?? {};
  const tier = meta.tier as Tier | undefined;
  if (meta.flow !== "onboarding" || !meta.practiceId || !tier || !TIER_ORDER.includes(tier)) {
    return { ok: false, reason: "not_onboarding" };
  }
  if (expectedPracticeId && meta.practiceId !== expectedPracticeId) {
    return { ok: false, reason: "wrong_practice" };
  }
  if (session.status !== "complete") return { ok: false, reason: "not_complete" };

  const sub = session.subscription;
  if (!sub) return { ok: false, reason: "no_subscription" };
  // An unexpanded id (webhook payload) means Stripe created the subscription
  // when it completed the session; an expanded one must have started.
  if (typeof sub !== "string" && !STARTED.has(sub.status)) {
    return { ok: false, reason: "subscription_not_started" };
  }

  const customer = session.customer;
  return {
    ok: true,
    practiceId: meta.practiceId,
    tier,
    customerId: typeof customer === "string" ? customer : (customer?.id ?? null),
    subscriptionId: typeof sub === "string" ? sub : sub.id,
  };
}

// Records the subscription on the practice and, if it is still on the
// 'billing' step, makes it active. Returns whether THIS call activated it.
export async function activateOnboardingPractice(
  check: Extract<OnboardingSessionCheck, { ok: true }>,
): Promise<{ activated: boolean }> {
  await db1
    .update(practices)
    .set({
      subscriptionTier: check.tier,
      stripeSubscriptionId: check.subscriptionId,
      ...(check.customerId ? { stripeCustomerId: check.customerId } : {}),
      billingStatus: "active",
      graceUntil: null,
    })
    .where(eq(practices.id, check.practiceId));

  const moved = await db1
    .update(practices)
    .set({ onboardingState: "active" })
    .where(
      and(
        eq(practices.id, check.practiceId),
        eq(practices.onboardingState, "billing"),
      ),
    )
    .returning({ id: practices.id });

  if (moved.length === 0) return { activated: false };
  await emitPlatformEvent("onboarding.completed", { id: check.practiceId });
  return { activated: true };
}
