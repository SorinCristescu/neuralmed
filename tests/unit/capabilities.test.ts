import { describe, expect, it } from "vitest";
import { canClinical, canManage, canSchedule, isPhysician } from "@/lib/auth/capabilities";

const C = (isAdmin: boolean, clinicalRole: "physician" | "assistant" | "none") => ({ isAdmin, clinicalRole });

describe("capabilities", () => {
  it("pure admin: manage yes, clinical no", () => {
    const c = C(true, "none");
    expect(canManage(c)).toBe(true);
    expect(canClinical(c)).toBe(false);
    expect(canSchedule(c)).toBe(false);
    expect(isPhysician(c)).toBe(false);
  });
  it("admin+physician: everything", () => {
    const c = C(true, "physician");
    expect(canManage(c)).toBe(true);
    expect(canClinical(c)).toBe(true);
    expect(canSchedule(c)).toBe(true);
    expect(isPhysician(c)).toBe(true);
  });
  it("physician: clinical yes, manage no", () => {
    const c = C(false, "physician");
    expect(canManage(c)).toBe(false);
    expect(isPhysician(c)).toBe(true);
    expect(canClinical(c)).toBe(true);
  });
  it("assistant: clinical+schedule yes, physician no", () => {
    const c = C(false, "assistant");
    expect(canClinical(c)).toBe(true);
    expect(canSchedule(c)).toBe(true);
    expect(isPhysician(c)).toBe(false);
    expect(canManage(c)).toBe(false);
  });
});
