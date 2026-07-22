import { describe, expect, it } from "vitest";

import {
  canAdvance,
  nextState,
  ONBOARDING_STATES,
  stepIndex,
} from "@/features/onboarding/steps";

describe("onboarding state machine (FR-001)", () => {
  it("advances strictly one step forward", () => {
    expect(nextState("created")).toBe("contact");
    expect(nextState("contact")).toBe("team");
    expect(nextState("team")).toBe("operational");
    expect(nextState("operational")).toBe("active");
    expect(nextState("active")).toBeNull();
  });

  it("rejects skips and backward moves", () => {
    expect(canAdvance("created", "contact")).toBe(true);
    expect(canAdvance("created", "team")).toBe(false); // skip
    expect(canAdvance("team", "created")).toBe(false); // backward
    expect(canAdvance("operational", "team")).toBe(false);
    expect(canAdvance("active", "active")).toBe(false);
  });

  it("orders all five states", () => {
    expect(ONBOARDING_STATES.map(stepIndex)).toEqual([0, 1, 2, 3, 4]);
  });
});
