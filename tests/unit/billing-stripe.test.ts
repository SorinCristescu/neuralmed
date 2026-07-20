import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildLineItems,
  TIER_CONFIG,
  TIER_ORDER,
} from "@/features/billing/server/stripe";

// TASK-064: the base plan always bills qty 1; a seat line is added ONLY when
// the tier has a configured seat price AND there are additional physicians.

afterEach(() => vi.unstubAllEnvs());

describe("buildLineItems", () => {
  it("base plan only when there are no additional seats", () => {
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL", "price_pro");
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL_SEAT", "price_pro_seat");
    const items = buildLineItems("professional", 0);
    expect(items).toEqual([{ price: "price_pro", quantity: 1 }]);
  });

  it("adds a seat line with the additional-physician quantity", () => {
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL", "price_pro");
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL_SEAT", "price_pro_seat");
    const items = buildLineItems("professional", 3);
    expect(items).toEqual([
      { price: "price_pro", quantity: 1 },
      { price: "price_pro_seat", quantity: 3 },
    ]);
  });

  it("no seat line when the tier has no seat price configured", () => {
    vi.stubEnv("STRIPE_PRICE_STARTER", "price_starter");
    vi.stubEnv("STRIPE_PRICE_STARTER_SEAT", "");
    const items = buildLineItems("starter", 5);
    expect(items).toEqual([{ price: "price_starter", quantity: 1 }]);
  });

  it("throws when the base price env is missing", () => {
    vi.stubEnv("STRIPE_PRICE_PREMIUM", "");
    expect(() => buildLineItems("premium", 0)).toThrow(/STRIPE_PRICE_PREMIUM/);
  });
});

describe("tier config", () => {
  it("prices the three tiers in EUR with a 14-day Professional trial", () => {
    expect(TIER_ORDER).toEqual(["starter", "professional", "premium"]);
    expect(TIER_CONFIG.starter.monthlyEur).toBe(149);
    expect(TIER_CONFIG.professional.monthlyEur).toBe(349);
    expect(TIER_CONFIG.premium.monthlyEur).toBe(599);
    expect(TIER_CONFIG.professional.trialDays).toBe(14);
    expect(TIER_CONFIG.starter.trialDays).toBe(0);
  });
});
