import { describe, expect, it } from "vitest";

import { mustFinishOnboarding } from "@/features/onboarding/gate";

// docs/plans/stripe-onboarding.md: no card, no cabinet — the practice shell
// is closed until the practice is active.

describe("mustFinishOnboarding", () => {
  it("sends every not-yet-active cabinet back to the wizard", () => {
    for (const state of ["created", "contact", "team", "operational", "billing"]) {
      expect(mustFinishOnboarding({ onboardingState: state, superAdmin: false, demo: false }), state).toBe(true);
    }
  });

  it("lets an active cabinet in", () => {
    expect(mustFinishOnboarding({ onboardingState: "active", superAdmin: false, demo: false })).toBe(false);
  });

  it("never gates platform staff or the demo", () => {
    expect(mustFinishOnboarding({ onboardingState: "billing", superAdmin: true, demo: false })).toBe(false);
    expect(mustFinishOnboarding({ onboardingState: "created", superAdmin: false, demo: true })).toBe(false);
  });

  it("treats an unknown practice row as not active", () => {
    expect(mustFinishOnboarding({ onboardingState: null, superAdmin: false, demo: false })).toBe(true);
  });
});
