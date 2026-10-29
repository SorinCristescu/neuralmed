import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildLineItems,
  isIntervalAvailable,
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

describe("annual billing (2 months free)", () => {
  it("bills the annual base and seat prices for interval year", () => {
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL_ANNUAL", "price_pro_year");
    vi.stubEnv("STRIPE_PRICE_PROFESSIONAL_SEAT_ANNUAL", "price_pro_seat_year");
    const items = buildLineItems("professional", 2, "year");
    expect(items).toEqual([
      { price: "price_pro_year", quantity: 1 },
      { price: "price_pro_seat_year", quantity: 2 },
    ]);
  });

  it("monthly stays the default interval", () => {
    vi.stubEnv("STRIPE_PRICE_STARTER", "price_starter");
    vi.stubEnv("STRIPE_PRICE_STARTER_ANNUAL", "price_starter_year");
    expect(buildLineItems("starter", 0)).toEqual([{ price: "price_starter", quantity: 1 }]);
  });

  it("throws when the annual base price env is missing", () => {
    vi.stubEnv("STRIPE_PRICE_PREMIUM_ANNUAL", "");
    expect(() => buildLineItems("premium", 0, "year")).toThrow(/STRIPE_PRICE_PREMIUM_ANNUAL/);
  });

  it("offers annual only where its base price is configured", () => {
    vi.stubEnv("STRIPE_PRICE_STARTER_ANNUAL", "price_starter_year");
    vi.stubEnv("STRIPE_PRICE_PREMIUM_ANNUAL", "");
    expect(isIntervalAvailable("starter", "year")).toBe(true);
    expect(isIntervalAvailable("premium", "year")).toBe(false);
  });

  it("prices a year as ten months", () => {
    for (const tier of TIER_ORDER) {
      expect(TIER_CONFIG[tier].annualEur).toBe(TIER_CONFIG[tier].monthlyEur * 10);
    }
    expect(TIER_CONFIG.starter.annualEur).toBe(1490);
    expect(TIER_CONFIG.professional.annualEur).toBe(3490);
    expect(TIER_CONFIG.premium.annualEur).toBe(5990);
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
