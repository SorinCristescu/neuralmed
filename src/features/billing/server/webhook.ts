import "server-only";

import { eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { billingEvents, practices } from "@/lib/db/tier1/schema";
import { TIER_CONFIG, TIER_ORDER, type Tier } from "@/features/billing/server/stripe";
import { emitPlatformEvent } from "@/lib/platform/events";

// Stripe webhook interpretation (TASK-065, PRD §10 Webhook Handling). The
// event → practice-state mapping is a PURE function (interpretStripeEvent) so
// every lifecycle transition is unit-testable; the route verifies the
// signature, calls this, and applies the patch.

export const GRACE_DAYS = 7;

export type BillingPatch = {
  subscriptionTier?: Tier;
  stripeSubscriptionId?: string | null;
  billingStatus?: "active" | "past_due" | "grace";
  graceUntil?: Date | null;
};

export type BillingOutcome = {
  // How to locate the practice: metadata practiceId wins, else the customer id.
  practiceId: string | null;
  customerId: string | null;
  patch: BillingPatch;
  paymentFailed: boolean; // → admin notification (email is TASK-071)
  eventType?: string; // TASK-111: recorded in the billing_events side-log
};

// Reverse-map a Stripe price id to its tier via the configured env ids,
// monthly or annual.
export function tierFromPriceId(priceId: string | undefined): Tier | null {
  if (!priceId) return null;
  for (const tier of TIER_ORDER) {
    const cfg = TIER_CONFIG[tier];
    if (process.env[cfg.basePriceEnv] === priceId) return tier;
    if (process.env[cfg.annualBasePriceEnv] === priceId) return tier;
  }
  return null;
}

// Minimal shapes of the events we handle (the real Stripe types are wider).
type StripeEventLike = {
  type: string;
  data: { object: Record<string, unknown> };
};

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

export function interpretStripeEvent(
  event: StripeEventLike,
  now: Date,
  tierResolver: (priceId: string | undefined) => Tier | null = tierFromPriceId,
): BillingOutcome | null {
  const obj = event.data.object;
  const graceAt = new Date(now.getTime() + GRACE_DAYS * 86_400_000);

  switch (event.type) {
    case "checkout.session.completed": {
      // Only a subscription Checkout activates the plan. A one-off payment
      // (a teleconsultation, #250) completes a Checkout too and must leave
      // the subscription alone.
      if (obj.mode !== "subscription") return null;
      const metadata = (obj.metadata ?? {}) as Record<string, unknown>;
      const tier = str(metadata.tier) as Tier | null;
      return {
        practiceId: str(metadata.practiceId),
        customerId: str(obj.customer),
        patch: {
          ...(tier ? { subscriptionTier: tier } : {}),
          stripeSubscriptionId: str(obj.subscription),
          billingStatus: "active",
          graceUntil: null,
        },
        paymentFailed: false,
      };
    }
    case "customer.subscription.updated": {
      const status = str(obj.status); // active | trialing | past_due | ...
      // Tier from the first subscription item's price.
      const items = (obj.items as { data?: { price?: { id?: string } }[] } | undefined)
        ?.data;
      const tier = tierResolver(items?.[0]?.price?.id);
      const patch: BillingPatch = {
        ...(tier ? { subscriptionTier: tier } : {}),
        stripeSubscriptionId: str(obj.id),
      };
      if (status === "past_due" || status === "unpaid") {
        patch.billingStatus = "past_due";
        patch.graceUntil = graceAt;
      } else if (status === "active" || status === "trialing") {
        patch.billingStatus = "active";
        patch.graceUntil = null;
      }
      return { practiceId: null, customerId: str(obj.customer), patch, paymentFailed: false };
    }
    case "customer.subscription.deleted": {
      // Read-only grace mode: keep the tier (data/exports reflect it), AI off.
      return {
        practiceId: null,
        customerId: str(obj.customer),
        patch: { billingStatus: "grace", stripeSubscriptionId: null },
        paymentFailed: false,
      };
    }
    case "invoice.payment_failed": {
      return {
        practiceId: null,
        customerId: str(obj.customer),
        patch: { billingStatus: "past_due", graceUntil: graceAt },
        paymentFailed: true,
      };
    }
    default:
      return null; // ignore unrelated events
  }
}

// Apply the outcome: locate the practice (metadata id, else customer id) and
// patch it. Returns the practiceId touched (for the payment-failed notify),
// or null when no practice matched.
export async function applyBillingOutcome(
  outcome: BillingOutcome,
): Promise<string | null> {
  if (Object.keys(outcome.patch).length === 0) return null;

  let practiceId = outcome.practiceId;
  if (!practiceId && outcome.customerId) {
    const [row] = await db1
      .select({ id: practices.id })
      .from(practices)
      .where(eq(practices.stripeCustomerId, outcome.customerId))
      .limit(1);
    practiceId = row?.id ?? null;
  }
  if (!practiceId) return null;

  await db1.update(practices).set(outcome.patch).where(eq(practices.id, practiceId));

  // TASK-111 side-log: the mutable practices row can't reconstruct history;
  // the financial view (MRR trend, churn) reads this append-only record.
  // Best-effort — a log failure must never fail the webhook.
  try {
    await db1.insert(billingEvents).values({
      practiceId,
      stripeEventType: outcome.eventType ?? "unknown",
      subscriptionTier: outcome.patch.subscriptionTier ?? null,
      billingStatus: outcome.patch.billingStatus ?? null,
      graceUntil: outcome.patch.graceUntil ?? null,
    });
  } catch (err) {
    console.error(
      "[billing] event log failed:",
      err instanceof Error ? err.message : err,
    );
  }
  // Automatizări (platform events): activation, failed payment, cancellation.
  if (outcome.paymentFailed) await emitPlatformEvent("billing.payment_failed", { id: practiceId });
  else if (outcome.patch.billingStatus === "active") await emitPlatformEvent("billing.activated", { id: practiceId });
  else if (outcome.patch.billingStatus === "grace") await emitPlatformEvent("billing.cancelled", { id: practiceId });
  return practiceId;
}
