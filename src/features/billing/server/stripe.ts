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

// Billing period. Annual = "2 luni gratuite": a year is billed as ten months,
// on its own Stripe prices (base and seat), so the discount lives in Stripe,
// not in a coupon. docs/plans/costuri-si-preturi.md §5.
export type Interval = "month" | "year";
export const INTERVALS: Interval[] = ["month", "year"];
export const MONTHS_PAID_PER_YEAR = 10;

type TierConfig = {
  label: string;
  monthlyEur: number;
  annualEur: number; // monthlyEur × MONTHS_PAID_PER_YEAR
  basePriceEnv: string; // env var holding the Stripe base price id
  seatPriceEnv: string; // env var holding the per-additional-seat price id
  annualBasePriceEnv: string; // the same, billed yearly
  annualSeatPriceEnv: string;
  trialDays: number;
};

export const TIER_CONFIG: Record<Tier, TierConfig> = {
  starter: {
    label: "Starter",
    monthlyEur: 149,
    annualEur: 149 * MONTHS_PAID_PER_YEAR,
    basePriceEnv: "STRIPE_PRICE_STARTER",
    seatPriceEnv: "STRIPE_PRICE_STARTER_SEAT",
    annualBasePriceEnv: "STRIPE_PRICE_STARTER_ANNUAL",
    annualSeatPriceEnv: "STRIPE_PRICE_STARTER_SEAT_ANNUAL",
    trialDays: 0,
  },
  professional: {
    label: "Professional",
    monthlyEur: 349,
    annualEur: 349 * MONTHS_PAID_PER_YEAR,
    basePriceEnv: "STRIPE_PRICE_PROFESSIONAL",
    seatPriceEnv: "STRIPE_PRICE_PROFESSIONAL_SEAT",
    annualBasePriceEnv: "STRIPE_PRICE_PROFESSIONAL_ANNUAL",
    annualSeatPriceEnv: "STRIPE_PRICE_PROFESSIONAL_SEAT_ANNUAL",
    trialDays: 14, // pilots start on the tier that includes the scribe
  },
  premium: {
    label: "Premium",
    monthlyEur: 599,
    annualEur: 599 * MONTHS_PAID_PER_YEAR,
    basePriceEnv: "STRIPE_PRICE_PREMIUM",
    seatPriceEnv: "STRIPE_PRICE_PREMIUM_SEAT",
    annualBasePriceEnv: "STRIPE_PRICE_PREMIUM_ANNUAL",
    annualSeatPriceEnv: "STRIPE_PRICE_PREMIUM_SEAT_ANNUAL",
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

function priceEnvs(tier: Tier, interval: Interval): { base: string; seat: string } {
  const cfg = TIER_CONFIG[tier];
  return interval === "year"
    ? { base: cfg.annualBasePriceEnv, seat: cfg.annualSeatPriceEnv }
    : { base: cfg.basePriceEnv, seat: cfg.seatPriceEnv };
}

// A billing period can be chosen only once its base price exists in Stripe
// (annual prices are created separately from the monthly ones).
export function isIntervalAvailable(tier: Tier, interval: Interval): boolean {
  return Boolean(process.env[priceEnvs(tier, interval).base]);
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
  interval: Interval = "month",
): Stripe.Checkout.SessionCreateParams.LineItem[] {
  const env = priceEnvs(tier, interval);
  const basePrice = process.env[env.base];
  if (!basePrice) throw new Error(`missing ${env.base}`);
  const items: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: basePrice, quantity: 1 },
  ];
  const seatPrice = process.env[env.seat];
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
  params: { practiceId: string; tier: Tier; interval?: Interval; origin: string },
  stripe: StripeLike | null = getStripe(),
): Promise<CheckoutResult> {
  if (!stripe) return { ok: false, reason: "not_configured" };
  const cfg = TIER_CONFIG[params.tier];
  const customerId = await ensureCustomer(params.practiceId, stripe);
  const seats = await additionalPhysicianSeats(params.practiceId);
  const interval = params.interval ?? "month";

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: buildLineItems(params.tier, seats, interval),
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
    metadata: { practiceId: params.practiceId, tier: params.tier, interval },
    success_url: `${params.origin}/profile?checkout=success`,
    cancel_url: `${params.origin}/profile?checkout=cancelled`,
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
    return_url: `${params.origin}/profile`,
  });
  return { ok: true, url: session.url };
}
