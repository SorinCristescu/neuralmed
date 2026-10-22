import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";

import type Stripe from "stripe";
import {
  additionalPhysicianSeats,
  createCheckoutSession,
  type StripeLike,
} from "@/features/billing/server/stripe";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// TASK-064 (CI-blocking, live DB): the seat quantity is derived from the
// practice's onboarded physicians beyond the owner, and the checkout session
// carries the right line items + a Stripe customer created once and reused.
// Stripe is faked — no live keys, no network.

afterEach(() => vi.unstubAllEnvs());

function fakeStripe() {
  const calls: {
    customers: Stripe.CustomerCreateParams[];
    sessions: Stripe.Checkout.SessionCreateParams[];
  } = { customers: [], sessions: [] };
  const stripe: StripeLike = {
    customers: {
      create: async (params) => {
        calls.customers.push(params);
        return { id: `cus_${calls.customers.length}` };
      },
    },
    checkout: {
      sessions: {
        create: async (params) => {
          calls.sessions.push(params);
          return { id: "cs_1", url: "https://checkout.stripe.test/cs_1", client_secret: null };
        },
        retrieve: async () => {
          throw new Error("not used");
        },
      },
    },
    billingPortal: { sessions: { create: async () => ({ url: "https://portal.test" }) } },
  };
  return { stripe, calls };
}

async function seedPractice(physicianCount: number) {
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_bill_${randomUUID().slice(0, 12)}`, name: "Cabinet Billing", specialty: "cardiologie" })
    .returning({ id: practices.id });
  for (let i = 0; i < physicianCount; i++) {
    await db1.insert(members).values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: `Dr. ${i}`,
    });
  }
  // An assistant + an admin must NOT count toward seats.
  await db1.insert(members).values({
    practiceId: practice.id,
    clerkUserId: `user_${randomUUID().slice(0, 12)}`,
    role: "assistant",
    displayName: "Asistentă",
  });
  return practice.id;
}

describe("billing checkout (TASK-064)", () => {
  it("counts additional physician seats (physicians beyond the owner)", async () => {
    expect(await additionalPhysicianSeats(await seedPractice(1))).toBe(0);
    expect(await additionalPhysicianSeats(await seedPractice(3))).toBe(2);
  });

  it("checkout builds the base + seat line items and reuses the Stripe customer", async () => {
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL", "price_pro");
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL_SEAT", "price_pro_seat");
    const practiceId = await seedPractice(3); // owner + 2 additional
    const { stripe, calls } = fakeStripe();

    const res = await createCheckoutSession(
      { practiceId, tier: "professional", origin: "https://app.test" },
      stripe,
    );
    expect(res).toEqual({ ok: true, url: "https://checkout.stripe.test/cs_1" });

    const session = calls.sessions[0];
    expect(session.mode).toBe("subscription");
    expect(session.line_items).toEqual([
      { price: "price_pro", quantity: 1 },
      { price: "price_pro_seat", quantity: 2 },
    ]);
    // Re-subscribing from Profil: no trial (the trial belongs to onboarding),
    // and Stripe Tax stays off until STRIPE_AUTOMATIC_TAX=1.
    expect(session.subscription_data).toBeUndefined();
    expect(session.automatic_tax).toBeUndefined();
    expect(session.custom_fields?.[0]?.key).toBe("cui");
    expect(session.metadata).toMatchObject({ practiceId, tier: "professional" });

    // The Stripe customer id is persisted…
    const [row] = await db1
      .select({ cust: practices.stripeCustomerId })
      .from(practices)
      .where(eq(practices.id, practiceId));
    expect(row.cust).toBe("cus_1");

    // …and reused on a second checkout (no new customer created).
    await createCheckoutSession(
      { practiceId, tier: "professional", origin: "https://app.test" },
      stripe,
    );
    expect(calls.customers).toHaveLength(1);
  });

  it("refuses a second subscription for a practice that already has one", async () => {
    vi.stubEnv("STRIPE_PRICE_PREMIUM", "price_prem");
    const practiceId = await seedPractice(1);
    await db1
      .update(practices)
      .set({ stripeSubscriptionId: "sub_existing" })
      .where(eq(practices.id, practiceId));
    const { stripe, calls } = fakeStripe();

    const res = await createCheckoutSession(
      { practiceId, tier: "premium", origin: "https://app.test" },
      stripe,
    );
    expect(res).toEqual({ ok: false, reason: "already_subscribed" });
    expect(calls.sessions).toHaveLength(0);
  });

  it("returns not_configured when Stripe is absent", async () => {
    const practiceId = await seedPractice(1);
    const res = await createCheckoutSession(
      { practiceId, tier: "starter", origin: "https://app.test" },
      null,
    );
    expect(res).toEqual({ ok: false, reason: "not_configured" });
  });
});
