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
  summary: string; // what the tier adds, shown on the plan cards
  basePriceEnv: string; // env var holding the Stripe base price id
  seatPriceEnv: string; // env var holding the per-additional-seat price id
};

export const TIER_CONFIG: Record<Tier, TierConfig> = {
  starter: {
    label: "Starter",
    monthlyEur: 149,
    summary: "Funcțiile de bază ale cabinetului.",
    basePriceEnv: "STRIPE_PRICE_STARTER",
    seatPriceEnv: "STRIPE_PRICE_STARTER_SEAT",
  },
  professional: {
    label: "Professional",
    monthlyEur: 349,
    summary: "Plus Scrib AI.",
    basePriceEnv: "STRIPE_PRICE_PROFESSIONAL",
    seatPriceEnv: "STRIPE_PRICE_PROFESSIONAL_SEAT",
  },
  premium: {
    label: "Premium",
    monthlyEur: 599,
    summary: "Plus recepția AI la telefon.",
    basePriceEnv: "STRIPE_PRICE_PREMIUM",
    seatPriceEnv: "STRIPE_PRICE_PREMIUM_SEAT",
  },
};

// Every new cabinet starts its subscription with this free trial, on any
// plan, card required (docs/plans/stripe-onboarding.md). Only the onboarding
// session grants it: a re-subscription from Profil is billed straight away.
export const ONBOARDING_TRIAL_DAYS = 7;

// Stripe Tax needs NeuralMed's own company and tax registration, which only
// exist once the Stripe account is activated. Until then it stays off, so the
// sandbox works end to end.
export function automaticTaxEnabled(): boolean {
  return process.env.STRIPE_AUTOMATIC_TAX === "1";
}

// The fields of a Checkout Session the onboarding activation reads. The
// subscription is an id in webhook payloads and an object when expanded.
export type CheckoutSessionLike = {
  id: string;
  status: string | null; // open | complete | expired
  customer: string | { id: string } | null;
  metadata: Record<string, string> | null;
  subscription: string | { id: string; status: string } | null;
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
      ): Promise<{ id: string; url: string | null; client_secret: string | null }>;
      retrieve(
        id: string,
        params?: Stripe.Checkout.SessionRetrieveParams,
      ): Promise<CheckoutSessionLike>;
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

// Does onboarding end with the card step? Always in production — without
// keys there, the step says payments are not configured and the cabinet stays
// inactive (fail closed). Elsewhere (local dev, CI, previews without keys)
// the step is skipped so the wizard still completes.
export function billingStepRequired(): boolean {
  return isBillingConfigured() || process.env.VERCEL_ENV === "production";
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
  | { ok: false; reason: "not_configured" | "no_url" | "already_subscribed" };

// Subscription-mode hosted Checkout from Profil (re-subscribing after a
// cancellation): base plan + seat quantity line, CUI collected via a custom
// field, Stripe Tax when enabled, no trial (the trial belongs to onboarding).
// success/cancel return to the billing settings page.
export async function createCheckoutSession(
  params: { practiceId: string; tier: Tier; origin: string },
  stripe: StripeLike | null = getStripe(),
): Promise<CheckoutResult> {
  if (!stripe) return { ok: false, reason: "not_configured" };
  // Every cabinet subscribes during onboarding; a second Checkout would start
  // a second, parallel subscription. Plan changes go through the portal.
  const [current] = await db1
    .select({ sub: practices.stripeSubscriptionId })
    .from(practices)
    .where(eq(practices.id, params.practiceId))
    .limit(1);
  if (current?.sub) return { ok: false, reason: "already_subscribed" };
  const customerId = await ensureCustomer(params.practiceId, stripe);
  const seats = await additionalPhysicianSeats(params.practiceId);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: buildLineItems(params.tier, seats),
    currency: "eur",
    ...(automaticTaxEnabled()
      ? { automatic_tax: { enabled: true }, customer_update: { name: "auto", address: "auto" } }
      : {}),
    custom_fields: [
      {
        key: "cui",
        label: { type: "custom", custom: "Cod fiscal (CUI)" },
        type: "text",
        optional: false,
      },
    ],
    metadata: { practiceId: params.practiceId, tier: params.tier },
    success_url: `${params.origin}/profile?checkout=success`,
    cancel_url: `${params.origin}/profile?checkout=cancelled`,
  });
  return session.url
    ? { ok: true, url: session.url }
    : { ok: false, reason: "no_url" };
}

// Onboarding's last step (docs/plans/stripe-onboarding.md): an embedded
// Checkout Session (Payment Element, ui_mode "elements") that starts the
// subscription with the free trial and saves the card for the first charge.
// Pure, so the exact parameters are unit-tested.
export function buildOnboardingSessionParams(params: {
  practiceId: string;
  tier: Tier;
  customerId: string;
  additionalSeats: number;
  origin: string;
}): Stripe.Checkout.SessionCreateParams {
  const meta = { practiceId: params.practiceId, tier: params.tier };
  return {
    ui_mode: "elements",
    mode: "subscription",
    customer: params.customerId,
    line_items: buildLineItems(params.tier, params.additionalSeats),
    currency: "eur",
    // The card is required even though nothing is charged today.
    payment_method_collection: "always",
    subscription_data: {
      trial_period_days: ONBOARDING_TRIAL_DAYS,
      metadata: meta,
    },
    metadata: { ...meta, flow: "onboarding" },
    return_url: `${params.origin}/onboarding?session_id={CHECKOUT_SESSION_ID}`,
  };
}

export type OnboardingCheckoutResult =
  | { ok: true; clientSecret: string }
  | { ok: false; reason: "not_configured" | "no_client_secret" };

export async function createOnboardingCheckoutSession(
  params: { practiceId: string; tier: Tier; origin: string },
  stripe: StripeLike | null = getStripe(),
): Promise<OnboardingCheckoutResult> {
  if (!stripe) return { ok: false, reason: "not_configured" };
  const customerId = await ensureCustomer(params.practiceId, stripe);
  const additionalSeats = await additionalPhysicianSeats(params.practiceId);
  const session = await stripe.checkout.sessions.create(
    buildOnboardingSessionParams({ ...params, customerId, additionalSeats }),
  );
  return session.client_secret
    ? { ok: true, clientSecret: session.client_secret }
    : { ok: false, reason: "no_client_secret" };
}

// The session as Stripe has it now, with the subscription expanded so its
// status can be checked on the return to /onboarding.
export async function retrieveCheckoutSession(
  sessionId: string,
  stripe: StripeLike | null = getStripe(),
): Promise<CheckoutSessionLike | null> {
  if (!stripe) return null;
  return stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["subscription"],
  });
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
