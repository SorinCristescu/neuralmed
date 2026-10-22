import { afterEach, describe, expect, it, vi } from "vitest";

import { evaluateTierGate, isReadOnly } from "@/lib/auth/requireTier";
import {
  GRACE_DAYS,
  interpretStripeEvent,
  tierFromPriceId,
} from "@/features/billing/server/webhook";

// TASK-065: tier gating is pure over (tier, billing_status); webhook events
// map to billing-state patches deterministically.

const NOW = new Date("2026-07-20T00:00:00Z");

describe("evaluateTierGate", () => {
  it("blocks a lower tier from a higher-tier feature", () => {
    expect(evaluateTierGate({ tier: "starter", status: "active" }, "professional")).toEqual({
      ok: false,
      reason: "upgrade_required",
    });
  });

  it("allows the required tier and above", () => {
    expect(evaluateTierGate({ tier: "professional", status: "active" }, "professional").ok).toBe(true);
    expect(evaluateTierGate({ tier: "premium", status: "active" }, "professional").ok).toBe(true);
  });

  it("read-only grace blocks AI features regardless of tier", () => {
    expect(evaluateTierGate({ tier: "premium", status: "grace" }, "professional")).toEqual({
      ok: false,
      reason: "read_only",
    });
    expect(isReadOnly("grace")).toBe(true);
    expect(isReadOnly("past_due")).toBe(false); // warning window, AI still on
  });

  it("past_due keeps AI on while the tier is sufficient", () => {
    expect(evaluateTierGate({ tier: "professional", status: "past_due" }, "professional").ok).toBe(true);
  });
});

describe("interpretStripeEvent", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("checkout.session.completed activates the tier from metadata", () => {
    const out = interpretStripeEvent(
      {
        type: "checkout.session.completed",
        data: {
          object: {
            customer: "cus_1",
            subscription: "sub_1",
            metadata: { practiceId: "p1", tier: "professional" },
          },
        },
      },
      NOW,
    );
    expect(out).toEqual({
      practiceId: "p1",
      customerId: "cus_1",
      patch: {
        subscriptionTier: "professional",
        stripeSubscriptionId: "sub_1",
        billingStatus: "active",
        graceUntil: null,
      },
      paymentFailed: false,
    });
  });

  it("subscription deleted → read-only grace, tier kept", () => {
    const out = interpretStripeEvent(
      { type: "customer.subscription.deleted", data: { object: { customer: "cus_9" } } },
      NOW,
    );
    expect(out?.patch).toEqual({ billingStatus: "grace", stripeSubscriptionId: null });
    expect(out?.customerId).toBe("cus_9");
  });

  it("payment_failed → past_due + a 7-day grace clock + notify flag", () => {
    const out = interpretStripeEvent(
      { type: "invoice.payment_failed", data: { object: { customer: "cus_2" } } },
      NOW,
    );
    expect(out?.paymentFailed).toBe(true);
    expect(out?.patch.billingStatus).toBe("past_due");
    const expected = new Date(NOW.getTime() + GRACE_DAYS * 86_400_000);
    expect(out?.patch.graceUntil?.toISOString()).toBe(expected.toISOString());
  });

  it("subscription.updated maps status → billing_status and price → tier", () => {
    vi.stubEnv("STRIPE_PRICE_PREMIUM", "price_prem");
    const out = interpretStripeEvent(
      {
        type: "customer.subscription.updated",
        data: {
          object: {
            id: "sub_5",
            customer: "cus_5",
            status: "active",
            items: { data: [{ price: { id: "price_prem" } }] },
          },
        },
      },
      NOW,
    );
    expect(out?.patch).toMatchObject({
      subscriptionTier: "premium",
      billingStatus: "active",
      graceUntil: null,
    });
  });

  it("subscription.updated to a stopped state → read-only grace", () => {
    for (const status of ["canceled", "incomplete_expired", "paused"]) {
      const out = interpretStripeEvent(
        {
          type: "customer.subscription.updated",
          data: { object: { id: "sub_6", customer: "cus_6", status, items: { data: [] } } },
        },
        NOW,
      );
      expect(out?.patch.billingStatus, status).toBe("grace");
    }
  });

  it("a canceled subscription is detached from the practice", () => {
    const out = interpretStripeEvent(
      {
        type: "customer.subscription.updated",
        data: { object: { id: "sub_7", customer: "cus_7", status: "canceled", items: { data: [] } } },
      },
      NOW,
    );
    expect(out?.patch.stripeSubscriptionId).toBeNull();
  });

  it("ignores unrelated events", () => {
    expect(
      interpretStripeEvent({ type: "customer.created", data: { object: {} } }, NOW),
    ).toBeNull();
  });

  it("tierFromPriceId reverse-maps configured price ids", () => {
    vi.stubEnv("STRIPE_PRICE_STARTER", "price_s");
    expect(tierFromPriceId("price_s")).toBe("starter");
    expect(tierFromPriceId("price_unknown")).toBeNull();
    expect(tierFromPriceId(undefined)).toBeNull();
  });
});
