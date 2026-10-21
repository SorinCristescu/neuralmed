import { describe, expect, it } from "vitest";

import { heardPortion, isBackchannel, isReadBackQuestion, shouldCutOnPartial } from "@/features/voice/bargeIn";

describe("barge-in rules", () => {
  it("recognises short listening sounds as backchannel", () => {
    for (const t of ["mhm", "Mhm.", "aha", "da", "da da", "da, da", "ok", "bine", "înțeleg", "așa", "hm", "îhî"]) {
      expect(isBackchannel(t), t).toBe(true);
    }
    for (const t of ["da, vreau joi", "nu", "joi la zece", "stați puțin", "nu, mai bine luni"]) {
      expect(isBackchannel(t), t).toBe(false);
    }
  });

  it("cuts the receptionist off on real speech, not on a backchannel", () => {
    expect(shouldCutOnPartial("stați puțin", { protectedLine: false })).toBe(true);
    expect(shouldCutOnPartial("joi", { protectedLine: false })).toBe(true);
    expect(shouldCutOnPartial("mhm", { protectedLine: false })).toBe(false);
    expect(shouldCutOnPartial("da", { protectedLine: false })).toBe(false);
    expect(shouldCutOnPartial("nu", { protectedLine: false })).toBe(true);
  });

  it("never cuts a protected line (112, AI disclosure, goodbye, transfer)", () => {
    expect(shouldCutOnPartial("stați puțin vă rog", { protectedLine: true })).toBe(false);
  });

  it("knows a read-back question, where a «da» is an answer", () => {
    expect(isReadBackQuestion("Mut programarea de joi pe vineri. Confirmați?")).toBe(true);
    expect(isReadBackQuestion("Anulez programarea de joi. Sunteți sigur?")).toBe(true);
    expect(isReadBackQuestion("Ce zi v-ar conveni?")).toBe(false);
    expect(isReadBackQuestion(null)).toBe(false);
  });

  it("keeps the words the caller actually heard", () => {
    const text = "Avem liber joi la nouă, la zece și la unsprezece. Care v-ar conveni?";
    expect(heardPortion(text, 1)).toBe(text);
    expect(heardPortion(text, 0)).toBe("");
    const half = heardPortion(text, 0.5);
    expect(text.startsWith(half)).toBe(true);
    expect(half.split(" ").length).toBeGreaterThan(3);
    expect(half.split(" ").length).toBeLessThan(text.split(" ").length);
  });
});
