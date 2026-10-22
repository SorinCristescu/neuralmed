import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";

import type Stripe from "stripe";
import {
  activateOnboardingPractice,
  checkOnboardingSession,
} from "@/features/billing/server/activation";
import {
  createOnboardingCheckoutSession,
  type CheckoutSessionLike,
  type StripeLike,
} from "@/features/billing/server/stripe";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Platform events start workflows; here we only count them.
const { emitPlatformEvent } = vi.hoisted(() => ({ emitPlatformEvent: vi.fn() }));
vi.mock("@/lib/platform/events", () => ({ emitPlatformEvent }));

// docs/plans/stripe-onboarding.md (live DB, Stripe faked): the card step
// creates an embedded trial session for the practice, and the practice moves
// 'billing' → 'active' exactly once, whichever of the return path and the
// webhook arrives first.

afterEach(() => {
  vi.unstubAllEnvs();
  emitPlatformEvent.mockClear();
});

async function seed(state: string, physicians = 1) {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_ob_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Onboarding",
      specialty: "cardiologie",
      contactEmail: "cabinet@exemplu.ro",
      onboardingState: state,
    })
    .returning({ id: practices.id });
  for (let i = 0; i < physicians; i++) {
    await db1.insert(members).values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: `Dr. ${i}`,
    });
  }
  return p.id;
}

const read = async (id: string) => {
  const [row] = await db1
    .select({
      state: practices.onboardingState,
      tier: practices.subscriptionTier,
      sub: practices.stripeSubscriptionId,
      cust: practices.stripeCustomerId,
      status: practices.billingStatus,
    })
    .from(practices)
    .where(eq(practices.id, id));
  return row;
};

const completeSession = (practiceId: string, tier = "professional"): CheckoutSessionLike => ({
  id: "cs_ob",
  status: "complete",
  customer: "cus_ob",
  metadata: { practiceId, tier, flow: "onboarding" },
  subscription: { id: `sub_${randomUUID().slice(0, 8)}`, status: "trialing" },
});

describe("onboarding card step (Stripe)", () => {
  it("creates an embedded 7-day-trial session with the extra physician seats", async () => {
    vi.stubEnv("STRIPE_PRICE_PREMIUM", "price_prem");
    vi.stubEnv("STRIPE_PRICE_PREMIUM_SEAT", "price_prem_seat");
    const practiceId = await seed("billing", 2);
    const sessions: Stripe.Checkout.SessionCreateParams[] = [];
    const stripe: StripeLike = {
      customers: { create: async () => ({ id: "cus_new" }) },
      checkout: {
        sessions: {
          create: async (params) => {
            sessions.push(params);
            return { id: "cs_1", url: null, client_secret: "cs_1_secret_x" };
          },
          retrieve: async () => {
            throw new Error("not used");
          },
        },
      },
      billingPortal: { sessions: { create: async () => ({ url: "" }) } },
    };

    const res = await createOnboardingCheckoutSession(
      { practiceId, tier: "premium", origin: "https://app.test" },
      stripe,
    );
    expect(res).toEqual({ ok: true, clientSecret: "cs_1_secret_x" });
    expect(sessions[0]).toMatchObject({
      ui_mode: "elements",
      customer: "cus_new",
      subscription_data: { trial_period_days: 7 },
      metadata: { practiceId, tier: "premium", flow: "onboarding" },
      line_items: [
        { price: "price_prem", quantity: 1 },
        { price: "price_prem_seat", quantity: 1 },
      ],
    });
    expect((await read(practiceId)).cust).toBe("cus_new");
  });

  it("activates from a complete session and records the subscription", async () => {
    const practiceId = await seed("billing");
    const session = completeSession(practiceId);
    const check = checkOnboardingSession(session, practiceId);
    expect(check.ok).toBe(true);
    if (!check.ok) return;

    expect(await activateOnboardingPractice(check)).toEqual({ activated: true });
    const row = await read(practiceId);
    expect(row).toMatchObject({
      state: "active",
      tier: "professional",
      cust: "cus_ob",
      status: "active",
    });
    expect(row.sub).toBe(check.subscriptionId);
  });

  it("return path + webhook activate once: onboarding.completed fires once", async () => {
    const practiceId = await seed("billing");
    const check = checkOnboardingSession(completeSession(practiceId), practiceId);
    if (!check.ok) throw new Error("expected ok");

    const first = await activateOnboardingPractice(check);
    const second = await activateOnboardingPractice(check);
    expect([first.activated, second.activated]).toEqual([true, false]);
    const completed = emitPlatformEvent.mock.calls.filter(
      ([type, payload]) => type === "onboarding.completed" && payload?.id === practiceId,
    );
    expect(completed).toHaveLength(1);
  });

  it("does not activate a practice that has not reached the card step", async () => {
    const practiceId = await seed("operational");
    const check = checkOnboardingSession(completeSession(practiceId), practiceId);
    if (!check.ok) throw new Error("expected ok");
    expect(await activateOnboardingPractice(check)).toEqual({ activated: false });
    expect((await read(practiceId)).state).toBe("operational");
  });

  it("an open session or another cabinet's session never activates", async () => {
    const practiceId = await seed("billing");
    expect(
      checkOnboardingSession({ ...completeSession(practiceId), status: "open" }, practiceId),
    ).toEqual({ ok: false, reason: "not_complete" });
    expect(checkOnboardingSession(completeSession(practiceId), randomUUID())).toEqual({
      ok: false,
      reason: "wrong_practice",
    });
    expect((await read(practiceId)).state).toBe("billing");
  });
});
