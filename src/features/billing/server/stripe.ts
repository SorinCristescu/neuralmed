import "server-only";

import Stripe from "stripe";
import { eq, and } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Stripe billing core (TASK-064, PRD §10). Three subscription tiers priced in
// EUR; the base plan includes the owner-physician's seat, and each ADDITIONAL
// onboarded physician is a Stripe quantity line on a per-seat price. Products
// and prices are created in the Stripe dashboard; their ids come from env so
// no price is hard-coded. Absent config → the billing UI shows "not
// configured" rather than erroring.
//
// The Stripe client is injectable (StripeLike) so the seat math and checkout
// line-item assembly are unit-testable without live keys.

export type Tier = "starter" | "professional" | "premium";

export const TIER_ORDER: Tier[] = ["starter", "professional", "premium"];

type TierConfig = {
  label: string;
  monthlyEur: number;
  basePriceEnv: string; // env var holding the Stripe base price id
  seatPriceEnv: string; // env var holding the per-additional-seat price id
  trialDays: number;
};

export const TIER_CONFIG: Record<Tier, TierConfig> = {
  starter: {
    label: "Starter",
    monthlyEur: 149,
    basePriceEnv: "STRIPE_PRICE_STARTER",
    seatPriceEnv: "STRIPE_PRICE_STARTER_SEAT",
    trialDays: 0,
  },
  professional: {
    label: "Professional",
    monthlyEur: 349,
    basePriceEnv: "STRIPE_PRICE_PROFESSIONAL",
    seatPriceEnv: "STRIPE_PRICE_PROFESSIONAL_SEAT",
    trialDays: 14, // pilots start on the tier that includes the scribe
  },
  premium: {
    label: "Premium",
    monthlyEur: 599,
    basePriceEnv: "STRIPE_PRICE_PREMIUM",
    seatPriceEnv: "STRIPE_PRICE_PREMIUM_SEAT",
    trialDays: 0,
  },
};

// The subset of the Stripe SDK this module uses — the seam tests inject.
export type StripeLike = {
  customers: {
    create(params: Stripe.CustomerCreateParams): Promise<{ id: string }>;
  };
  checkout: {
    sessions: {
      create(
        params: Stripe.Checkout.SessionCreateParams,
      ): Promise<{ id: string; url: string | null }>;
    };
  };
  billingPortal: {
    sessions: {
      create(
        params: Stripe.BillingPortal.SessionCreateParams,
      ): Promise<{ url: string }>;
    };
  };
};

export function getStripe(): StripeLike | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key) as unknown as StripeLike;
}

export function isBillingConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

// Additional-physician seats = onboarded physicians beyond the owner. The
// base plan covers the first physician; assistants/admins are never billed.
export async function additionalPhysicianSeats(
  practiceId: string,
): Promise<number> {
  const rows = await db1
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.practiceId, practiceId), eq(members.role, "physician")));
  return Math.max(0, rows.length - 1);
}

// Build the subscription line items: the base plan (qty 1) plus, when the
// tier has a configured seat price AND there are extra physicians, one seat
// line with quantity = additional seats. A tier without a seat price simply
// bills the base plan (seats folded into the flat fee).
export function buildLineItems(
  tier: Tier,
  additionalSeats: number,
): Stripe.Checkout.SessionCreateParams.LineItem[] {
  const cfg = TIER_CONFIG[tier];
  const basePrice = process.env[cfg.basePriceEnv];
  if (!basePrice) throw new Error(`missing ${cfg.basePriceEnv}`);
  const items: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: basePrice, quantity: 1 },
  ];
  const seatPrice = process.env[cfg.seatPriceEnv];
  if (seatPrice && additionalSeats > 0) {
    items.push({ price: seatPrice, quantity: additionalSeats });
  }
  return items;
}

async function ensureCustomer(
  practiceId: string,
  stripe: StripeLike,
): Promise<string> {
  const [practice] = await db1
    .select({
      id: practices.id,
      name: practices.name,
      stripeCustomerId: practices.stripeCustomerId,
      contactEmail: practices.contactEmail,
    })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  if (!practice) throw new Error("practice not found");
  if (practice.stripeCustomerId) return practice.stripeCustomerId;

  const customer = await stripe.customers.create({
    name: practice.name,
    email: practice.contactEmail ?? undefined,
    metadata: { practiceId },
  });
  await db1
    .update(practices)
    .set({ stripeCustomerId: customer.id })
    .where(eq(practices.id, practiceId));
  return customer.id;
}

export type CheckoutResult =
  | { ok: true; url: string }
  | { ok: false; reason: "not_configured" | "no_url" };

// Subscription-mode Checkout: base plan + seat quantity line, CUI collected
// via a custom field, Stripe Tax on, trial per tier. success/cancel return to
// the billing settings page.
export async function createCheckoutSession(
  params: { practiceId: string; tier: Tier; origin: string },
  stripe: StripeLike | null = getStripe(),
): Promise<CheckoutResult> {
  if (!stripe) return { ok: false, reason: "not_configured" };
  const cfg = TIER_CONFIG[params.tier];
  const customerId = await ensureCustomer(params.practiceId, stripe);
  const seats = await additionalPhysicianSeats(params.practiceId);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: buildLineItems(params.tier, seats),
    currency: "eur",
    automatic_tax: { enabled: true },
    customer_update: { name: "auto" },
    subscription_data:
      cfg.trialDays > 0 ? { trial_period_days: cfg.trialDays } : undefined,
    custom_fields: [
      {
        key: "cui",
        label: { type: "custom", custom: "Cod fiscal (CUI)" },
        type: "text",
        optional: false,
      },
    ],
    metadata: { practiceId: params.practiceId, tier: params.tier },
    success_url: `${params.origin}/settings/billing?checkout=success`,
    cancel_url: `${params.origin}/settings/billing?checkout=cancelled`,
  });
  return session.url
    ? { ok: true, url: session.url }
    : { ok: false, reason: "no_url" };
}

export type PortalResult =
  | { ok: true; url: string }
  | { ok: false; reason: "not_configured" | "no_customer" };

export async function createPortalSession(
  params: { practiceId: string; origin: string },
  stripe: StripeLike | null = getStripe(),
): Promise<PortalResult> {
  if (!stripe) return { ok: false, reason: "not_configured" };
  const [practice] = await db1
    .select({ stripeCustomerId: practices.stripeCustomerId })
    .from(practices)
    .where(eq(practices.id, params.practiceId))
    .limit(1);
  if (!practice?.stripeCustomerId) return { ok: false, reason: "no_customer" };
  const session = await stripe.billingPortal.sessions.create({
    customer: practice.stripeCustomerId,
    return_url: `${params.origin}/settings/billing`,
  });
  return { ok: true, url: session.url };
}
