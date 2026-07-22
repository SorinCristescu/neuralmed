import { randomUUID } from "node:crypto";

import { desc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { applyBillingOutcome } from "@/features/billing/server/webhook";
import { db1 } from "@/lib/db/tier1/client";
import { billingEvents, practices } from "@/lib/db/tier1/schema";

// TASK-111: every applied billing outcome appends to the billing_events
// side-log (the mutable practices row can't reconstruct history), and a
// log failure never breaks the webhook (best-effort by design).

let practiceId = "";

describe("billing events side-log", () => {
  it("seeds a practice", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test BillingLog",
        specialty: "general",
        stripeCustomerId: `cus_test_${randomUUID().slice(0, 10)}`,
      })
      .returning({ id: practices.id });
    practiceId = practice.id;
    expect(practiceId).toBeTruthy();
  });

  it("an applied outcome patches the practice AND appends the event", async () => {
    const applied = await applyBillingOutcome({
      practiceId,
      customerId: null,
      patch: { subscriptionTier: "professional", billingStatus: "active" },
      paymentFailed: false,
      eventType: "checkout.session.completed",
    });
    expect(applied).toBe(practiceId);

    const [practice] = await db1
      .select({ tier: practices.subscriptionTier, status: practices.billingStatus })
      .from(practices)
      .where(eq(practices.id, practiceId));
    expect(practice.tier).toBe("professional");
    expect(practice.status).toBe("active");

    const events = await db1
      .select()
      .from(billingEvents)
      .where(eq(billingEvents.practiceId, practiceId))
      .orderBy(desc(billingEvents.createdAt));
    expect(events).toHaveLength(1);
    expect(events[0].stripeEventType).toBe("checkout.session.completed");
    expect(events[0].subscriptionTier).toBe("professional");
    expect(events[0].billingStatus).toBe("active");
  });

  it("a cancellation appends a second event — history preserved", async () => {
    await applyBillingOutcome({
      practiceId: null,
      customerId: (
        await db1
          .select({ c: practices.stripeCustomerId })
          .from(practices)
          .where(eq(practices.id, practiceId))
      )[0].c,
      patch: { billingStatus: "grace", stripeSubscriptionId: null },
      paymentFailed: false,
      eventType: "customer.subscription.deleted",
    });

    const events = await db1
      .select()
      .from(billingEvents)
      .where(eq(billingEvents.practiceId, practiceId))
      .orderBy(desc(billingEvents.createdAt));
    expect(events).toHaveLength(2);
    expect(events[0].stripeEventType).toBe("customer.subscription.deleted");
    expect(events[0].billingStatus).toBe("grace");
    // The first event is untouched — append-only.
    expect(events[1].stripeEventType).toBe("checkout.session.completed");
  });

  it("an empty patch applies nothing and logs nothing", async () => {
    const applied = await applyBillingOutcome({
      practiceId,
      customerId: null,
      patch: {},
      paymentFailed: false,
      eventType: "noop",
    });
    expect(applied).toBeNull();
    const events = await db1
      .select({ id: billingEvents.id })
      .from(billingEvents)
      .where(eq(billingEvents.practiceId, practiceId));
    expect(events).toHaveLength(2);
  });
});
