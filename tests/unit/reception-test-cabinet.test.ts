import { describe, expect, it } from "vitest";

import {
  isReceptionTestSettings,
  receptionTestPracticeId,
} from "@/features/reception-lab/testCabinet";

describe("reception test cabinet", () => {
  it("recognises only an explicit receptionTest flag", () => {
    expect(isReceptionTestSettings({ receptionTest: true })).toBe(true);
    expect(isReceptionTestSettings({ receptionTest: "true" })).toBe(false);
    expect(isReceptionTestSettings({})).toBe(false);
    expect(isReceptionTestSettings(null)).toBe(false);
  });

  it("reads a uuid from RECEPTION_TEST_PRACTICE_ID and ignores anything else", () => {
    const id = "3f2c1a7e-1b2c-4d5e-8f90-1234567890ab";
    expect(receptionTestPracticeId({ RECEPTION_TEST_PRACTICE_ID: ` ${id} ` })).toBe(id);
    expect(receptionTestPracticeId({ RECEPTION_TEST_PRACTICE_ID: "nope" })).toBeNull();
    expect(receptionTestPracticeId({})).toBeNull();
  });
});
