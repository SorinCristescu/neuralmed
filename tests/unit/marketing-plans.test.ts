import { describe, expect, it } from "vitest";

import { TIER_CONFIG, TIER_ORDER } from "@/features/billing/server/stripe";
import { MARKETING_PLANS } from "@/components/features/marketing/plans";

// The marketing site must sell the plans billing actually charges for:
// same names, same order, same monthly and annual prices.

describe("MARKETING_PLANS", () => {
  it("lists the billing tiers in billing order", () => {
    expect(MARKETING_PLANS.map((p) => p.tier)).toEqual(TIER_ORDER);
  });

  it.each(TIER_ORDER)("%s has the billing name and monthly price", (tier) => {
    const plan = MARKETING_PLANS.find((p) => p.tier === tier);
    expect(plan?.name).toBe(TIER_CONFIG[tier].label);
    expect(plan?.monthlyEur).toBe(TIER_CONFIG[tier].monthlyEur);
    expect(plan?.annualEur).toBe(TIER_CONFIG[tier].annualEur);
  });

  it("sells Scrib AI only from Professional up", () => {
    const scribe = MARKETING_PLANS.map((p) => p.includesScribe);
    expect(scribe).toEqual([false, true, true]);
  });
});
