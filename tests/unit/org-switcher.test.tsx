// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Header switch: for the superAdmin, Platformă / their cabinets / Demo, the
// current place ticked; Demo is "în curând" until the demo app is configured.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
  usePathname: () => "/platform/today",
}));
const house = { id: "org_house", name: "Dr. House", hasImage: false, imageUrl: "" };
vi.mock("@clerk/nextjs", () => ({
  useOrganization: () => ({ organization: house }),
  useOrganizationList: () => ({
    isLoaded: true,
    setActive: async () => undefined,
    userMemberships: { data: [{ organization: house }], revalidate: () => undefined },
  }),
}));

const { OrgSwitcher } = await import("@/components/features/org/org-switcher");

afterEach(cleanup);

const open = (name: RegExp) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });

describe("OrgSwitcher", () => {
  it("on the platform, lists Platformă (current), the cabinet and Demo", () => {
    render(<OrgSwitcher plane="platform" superAdmin />);
    expect(screen.getByRole("button", { name: /spațiul de lucru/i }).textContent).toContain("Platformă");
    open(/spațiul de lucru/i);
    const items = screen.getAllByRole("menuitem").map((i) => i.textContent);
    expect(items).toEqual(["Platformă✓", "Dr. House", "Demoîn curând"]);
  });

  it("in the app, ticks the active cabinet and keeps Organizație nouă", () => {
    render(<OrgSwitcher superAdmin />);
    open(/cabinetul/i);
    const items = screen.getAllByRole("menuitem").map((i) => i.textContent);
    expect(items).toEqual(["Platformă", "Dr. House✓", "Demoîn curând", "+ Organizație nouă"]);
  });

  it("a plain member sees only the other cabinets and Organizație nouă", () => {
    render(<OrgSwitcher />);
    open(/cabinetul/i);
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["+ Organizație nouă"]);
  });
});
