import { describe, expect, it } from "vitest";
import { navHrefsFor } from "@/components/features/nav/SidebarNav";
import {
  canClinical,
  canManage,
  canOpen,
  canSchedule,
  homeFor,
  isPhysician,
  type AppPage,
  type MemberCaps,
} from "@/lib/auth/capabilities";

const C = (isAdmin: boolean, clinicalRole: MemberCaps["clinicalRole"]): MemberCaps => ({ isAdmin, clinicalRole });

const PAGES: AppPage[] = ["today", "appointments", "patients", "medications", "forms", "reports", "organization"];
const menu = (c: MemberCaps) =>
  navHrefsFor(Object.fromEntries(PAGES.map((p) => [p, canOpen(c, p)])) as Record<AppPage, boolean>);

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

  it("menu per role", () => {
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
    // A doctor without admin rights: everything except Organizație.
    expect(menu(C(false, "physician"))).toEqual([
      "/dashboard",
      "/appointments",
      "/patients",
      "/medications",
      "/forms",
      "/reports",
      "/documentatie",
    ]);
    expect(menu(C(false, "assistant"))).toEqual(["/appointments", "/patients", "/documentatie"]);
    expect(menu(C(false, "receptionist"))).toEqual(["/appointments", "/documentatie"]);
  });
  it("home: Azi for doctors and admins, Programări for assistants and reception", () => {
    expect(homeFor(C(false, "physician"))).toBe("/dashboard");
    expect(homeFor(C(true, "none"))).toBe("/dashboard");
    expect(homeFor(C(false, "assistant"))).toBe("/appointments");
    expect(homeFor(C(false, "receptionist"))).toBe("/appointments");
  });
});
