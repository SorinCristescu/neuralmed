import { afterEach, describe, expect, it, vi } from "vitest";

import { checkOnboardingSession } from "@/features/billing/server/activation";
import {
  billingStepRequired,
  buildOnboardingSessionParams,
  ONBOARDING_TRIAL_DAYS,
  type CheckoutSessionLike,
} from "@/features/billing/server/stripe";

// docs/plans/stripe-onboarding.md: the wizard's last step opens an embedded
// Checkout Session that starts the subscription with a 7-day trial and a
// required card; the practice activates only from a COMPLETE onboarding
// session whose subscription has started.

afterEach(() => vi.unstubAllEnvs());

describe("buildOnboardingSessionParams", () => {
  const base = {
    practiceId: "p_1",
    tier: "professional" as const,
    customerId: "cus_1",
    additionalSeats: 0,
    origin: "https://app.test",
  };

  it("embeds a subscription session with a 7-day trial and a required card", () => {
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL", "price_pro");
    const p = buildOnboardingSessionParams(base);
    expect(ONBOARDING_TRIAL_DAYS).toBe(7);
    expect(p.ui_mode).toBe("elements");
    expect(p.mode).toBe("subscription");
    expect(p.customer).toBe("cus_1");
    expect(p.currency).toBe("eur");
    expect(p.payment_method_collection).toBe("always");
    expect(p.subscription_data?.trial_period_days).toBe(7);
    expect(p.subscription_data?.metadata).toEqual({ practiceId: "p_1", tier: "professional" });
    expect(p.metadata).toEqual({ practiceId: "p_1", tier: "professional", flow: "onboarding" });
    expect(p.return_url).toBe(
      "https://app.test/onboarding?session_id={CHECKOUT_SESSION_ID}",
    );
    expect(p.line_items).toEqual([{ price: "price_pro", quantity: 1 }]);
  });

  it("bills additional physicians as a seat line", () => {
    vi.stubEnv("STRIPE_PRICE_STARTER", "price_st");
    vi.stubEnv("STRIPE_PRICE_STARTER_SEAT", "price_st_seat");
    const p = buildOnboardingSessionParams({ ...base, tier: "starter", additionalSeats: 2 });
    expect(p.line_items).toEqual([
      { price: "price_st", quantity: 1 },
      { price: "price_st_seat", quantity: 2 },
    ]);
  });

  it("keeps Stripe Tax off until the account is activated", () => {
    vi.stubEnv("STRIPE_PRICE_PREMIUM", "price_pr");
    const p = buildOnboardingSessionParams({ ...base, tier: "premium" });
    expect(p.automatic_tax).toBeUndefined();
  });
});

describe("checkOnboardingSession", () => {
  const session = (over: Partial<CheckoutSessionLike> = {}): CheckoutSessionLike => ({
    id: "cs_1",
    status: "complete",
    customer: "cus_1",
    metadata: { practiceId: "p_1", tier: "premium", flow: "onboarding" },
    subscription: { id: "sub_1", status: "trialing" },
    ...over,
  });

  it("accepts a complete session whose subscription is trialing", () => {
    expect(checkOnboardingSession(session(), "p_1")).toEqual({
      ok: true,
      practiceId: "p_1",
      tier: "premium",
      customerId: "cus_1",
      subscriptionId: "sub_1",
    });
  });

  it("accepts the webhook shape: unexpanded subscription and customer ids", () => {
    const res = checkOnboardingSession(session({ subscription: "sub_9", customer: { id: "cus_9" } }));
    expect(res).toMatchObject({ ok: true, subscriptionId: "sub_9", customerId: "cus_9" });
  });

  it("refuses a session that is still open", () => {
    expect(checkOnboardingSession(session({ status: "open" }), "p_1")).toEqual({
      ok: false,
      reason: "not_complete",
    });
  });

  it("refuses another cabinet's session", () => {
    expect(checkOnboardingSession(session(), "p_other")).toEqual({
      ok: false,
      reason: "wrong_practice",
    });
  });

  it("refuses a Profil checkout (not the onboarding flow)", () => {
    const res = checkOnboardingSession(
      session({ metadata: { practiceId: "p_1", tier: "premium" } }),
    );
    expect(res).toEqual({ ok: false, reason: "not_onboarding" });
  });

  it("refuses an unknown tier", () => {
    const res = checkOnboardingSession(
      session({ metadata: { practiceId: "p_1", tier: "gold", flow: "onboarding" } }),
    );
    expect(res).toEqual({ ok: false, reason: "not_onboarding" });
  });

  it("refuses a subscription that has not started", () => {
    const res = checkOnboardingSession(
      session({ subscription: { id: "sub_1", status: "incomplete" } }),
    );
    expect(res).toEqual({ ok: false, reason: "subscription_not_started" });
    expect(checkOnboardingSession(session({ subscription: null }))).toEqual({
      ok: false,
      reason: "no_subscription",
    });
  });
});

describe("billingStepRequired", () => {
  it("requires the card step whenever Stripe is configured", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(billingStepRequired()).toBe(true);
  });

  it("fails closed in production even without keys", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(billingStepRequired()).toBe(true);
  });

  it("skips the card step locally and in CI without keys", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("VERCEL_ENV", "");
    expect(billingStepRequired()).toBe(false);
  });
});
