import { describe, expect, it } from "vitest";
import { navHrefsFor } from "@/components/features/nav/SidebarNav";
import {
  canClinical,
  canManage,
  canSchedule,
  isAssistantOnly,
  isPhysician,
  type MemberCaps,
} from "@/lib/auth/capabilities";

const C = (isAdmin: boolean, clinicalRole: MemberCaps["clinicalRole"]): MemberCaps => ({ isAdmin, clinicalRole });

const menu = (c: MemberCaps) =>
  navHrefsFor({
    clinical: canClinical(c),
    manage: canManage(c),
    schedule: canSchedule(c),
    physician: isPhysician(c),
    assistantOnly: isAssistantOnly(c),
  });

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

  it("assistant without admin: only Programări, Pacienți, Documentație", () => {
    expect(isAssistantOnly(C(false, "assistant"))).toBe(true);
    expect(isAssistantOnly(C(true, "assistant"))).toBe(false);
    expect(isAssistantOnly(C(false, "physician"))).toBe(false);
    expect(menu(C(false, "assistant"))).toEqual(["/appointments", "/patients", "/documentatie"]);
  });
  it("admin+physician sees the whole menu", () => {
    expect(menu(C(true, "physician"))).toEqual([
      "/dashboard",
      "/appointments",
      "/patients",
      "/medications",
      "/forms",
      "/reports",
      "/account",
      "/documentatie",
    ]);
  });
  it("receptionist keeps Azi, Programări, Rapoarte, Documentație", () => {
    expect(menu(C(false, "receptionist"))).toEqual(["/dashboard", "/appointments", "/reports", "/documentatie"]);
  });
});
