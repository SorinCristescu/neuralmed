import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  applyBillingOutcome,
  interpretStripeEvent,
} from "@/features/billing/server/webhook";
import { requireTier } from "@/lib/auth/requireTier";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// TASK-065 (CI-blocking, live DB): webhook outcomes land on the practice by
// stripe_customer_id, and requireTier reads the resulting state — the full
// activate → payment-fail → grace lifecycle flips the scribe gate.

async function seed(customerId: string, tier = "starter") {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_bw_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Webhook",
      specialty: "cardiologie",
      subscriptionTier: tier,
      stripeCustomerId: customerId,
    })
    .returning({ id: practices.id });
  return p.id;
}

const readState = async (id: string) => {
  const [row] = await db1
    .select({
      tier: practices.subscriptionTier,
      status: practices.billingStatus,
      sub: practices.stripeSubscriptionId,
      grace: practices.graceUntil,
    })
    .from(practices)
    .where(eq(practices.id, id));
  return row;
};

describe("stripe billing lifecycle (TASK-065)", () => {
  it("checkout completed activates professional and opens the scribe gate", async () => {
    const cus = `cus_${randomUUID().slice(0, 12)}`;
    const id = await seed(cus);
    // starter → scribe gated.
    expect((await requireTier(id, "professional")).ok).toBe(false);

    const out = interpretStripeEvent(
      {
        type: "checkout.session.completed",
        data: { object: { mode: "subscription", customer: cus, subscription: "sub_x", metadata: { practiceId: id, tier: "professional" } } },
      },
      new Date(),
    )!;
    const touched = await applyBillingOutcome(out);
    expect(touched).toBe(id);

    const state = await readState(id);
    expect(state.tier).toBe("professional");
    expect(state.status).toBe("active");
    expect(state.sub).toBe("sub_x");
    expect((await requireTier(id, "professional")).ok).toBe(true); // gate open
  });

  it("payment_failed then subscription deleted → read-only grace (scribe off)", async () => {
    const cus = `cus_${randomUUID().slice(0, 12)}`;
    const id = await seed(cus, "professional");
    expect((await requireTier(id, "professional")).ok).toBe(true);

    // payment_failed → past_due (AI still on, warning window).
    await applyBillingOutcome(
      interpretStripeEvent(
        { type: "invoice.payment_failed", data: { object: { customer: cus } } },
        new Date(),
      )!,
    );
    let state = await readState(id);
    expect(state.status).toBe("past_due");
    expect(state.grace).not.toBeNull();
    expect((await requireTier(id, "professional")).ok).toBe(true); // still on

    // subscription deleted → grace (read-only, AI off), tier retained.
    await applyBillingOutcome(
      interpretStripeEvent(
        { type: "customer.subscription.deleted", data: { object: { customer: cus } } },
        new Date(),
      )!,
    );
    state = await readState(id);
    expect(state.status).toBe("grace");
    expect(state.tier).toBe("professional"); // data/exports still reflect it
    const gate = await requireTier(id, "professional");
    expect(gate).toEqual({ ok: false, reason: "read_only" });
  });

  it("an outcome for an unknown customer touches nothing", async () => {
    const out = interpretStripeEvent(
      { type: "invoice.payment_failed", data: { object: { customer: "cus_nope" } } },
      new Date(),
    )!;
    expect(await applyBillingOutcome(out)).toBeNull();
  });
});
