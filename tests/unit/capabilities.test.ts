import { describe, expect, it } from "vitest";
import { navHrefsFor } from "@/components/features/nav/SidebarNav";
import {
  canClinical,
  canManage,
  canOpen,
  canSchedule,
  homeFor,
  isPhysician,
  todayView,
  type AppPage,
  type MemberCaps,
} from "@/lib/auth/capabilities";

const C = (isAdmin: boolean, clinicalRole: MemberCaps["clinicalRole"]): MemberCaps => ({ isAdmin, clinicalRole });

const PAGES: AppPage[] = ["today", "appointments", "patients", "messages", "medications", "forms", "reports", "organization", "support"];
const menu = (c: MemberCaps) =>
  navHrefsFor(Object.fromEntries(PAGES.map((p) => [p, canOpen(c, p)])) as Record<AppPage, boolean>);

describe("capabilities", () => {
  it("pure admin: manage and schedule yes, clinical no (spec #1, D19)", () => {
    const c = C(true, "none");
    expect(canManage(c)).toBe(true);
    expect(canClinical(c)).toBe(false);
    expect(canSchedule(c)).toBe(true);
    expect(isPhysician(c)).toBe(false);
  });
  it("a member with no role and no admin right cannot schedule", () => {
    const c = C(false, "none");
    expect(canSchedule(c)).toBe(false);
    // No role yet: no patient register either (only working members see it).
    expect(menu(c)).toEqual(["/documentatie"]);
    expect(homeFor(c)).toBe("/documentatie");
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
      "/mesaje",
      "/medications",
      "/forms",
      "/reports",
      "/account",
      "/support",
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
    // Azi for everyone who works the day (#38); Pacienți for every member
    // (identity only, unless clinical): spec #1, D18.
    expect(menu(C(false, "assistant"))).toEqual(["/dashboard", "/appointments", "/patients", "/documentatie"]);
    // Mesaje (#90): the Recepție and the Admini, never the clinical staff alone.
    expect(menu(C(false, "receptionist"))).toEqual(["/dashboard", "/appointments", "/patients", "/mesaje", "/documentatie"]);
    // A pure admin works the front desk in a small cabinet: Programări too.
    expect(menu(C(true, "none"))).toEqual([
      "/dashboard",
      "/appointments",
      "/patients",
      "/mesaje",
      "/forms",
      "/reports",
      "/account",
      "/support",
      "/documentatie",
    ]);
  });

  it("Suport: the admins only; in the demo every visitor, whatever the persona (#224, #228)", () => {
    expect(canOpen(C(true, "none"), "support")).toBe(true);
    expect(canOpen(C(true, "physician"), "support")).toBe(true);
    for (const role of ["physician", "assistant", "receptionist", "none"] as const) {
      expect(canOpen(C(false, role), "support"), role).toBe(false);
    }
    const before = process.env.NEXT_PUBLIC_DEMO_MODE;
    process.env.NEXT_PUBLIC_DEMO_MODE = "1";
    try {
      expect(canOpen(C(true, "none"), "support")).toBe(true);
      expect(canOpen(C(false, "receptionist"), "support")).toBe(true);
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_DEMO_MODE;
      else process.env.NEXT_PUBLIC_DEMO_MODE = before;
    }
  });
  it("home: Azi for every working member (#38)", () => {
    expect(homeFor(C(false, "physician"))).toBe("/dashboard");
    expect(homeFor(C(true, "none"))).toBe("/dashboard");
    expect(homeFor(C(false, "assistant"))).toBe("/dashboard");
    expect(homeFor(C(false, "receptionist"))).toBe("/dashboard");
  });

  it("Azi: a physician's own day and drafts; the rest the whole cabinet's day and forms (#38)", () => {
    expect(todayView(C(false, "physician"))).toEqual({ scope: "own", drafts: true, formsToComplete: false });
    expect(todayView(C(true, "physician"))).toEqual({ scope: "own", drafts: true, formsToComplete: false });
    for (const c of [C(false, "receptionist"), C(false, "assistant"), C(true, "none")]) {
      expect(todayView(c), JSON.stringify(c)).toEqual({ scope: "cabinet", drafts: false, formsToComplete: true });
    }
    // Reports stay with the physician and the admin.
    expect(canOpen(C(false, "receptionist"), "reports")).toBe(false);
    expect(canOpen(C(false, "assistant"), "reports")).toBe(false);
  });
});
