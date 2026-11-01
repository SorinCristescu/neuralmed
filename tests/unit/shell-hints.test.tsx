// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Contextual hints on the cabinet shell (#195): every sidebar link explains
// its page, collapsed or expanded; the menu toggle speaks Romanian; the user
// card and the cabinet switcher explain themselves.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
  usePathname: () => "/dashboard",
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
vi.mock("@/lib/identity-view", () => ({
  useUserView: () => ({
    user: { fullName: "Ana Pop", imageUrl: "https://example.test/a.png" },
  }),
}));

const { SidebarNav } = await import("@/components/features/nav/SidebarNav");
const { UserCard } = await import("@/components/features/user/user-card");
const { OrgSwitcher } = await import("@/components/features/org/org-switcher");
const { SidebarProvider, SidebarTrigger } = await import("@/components/ui/sidebar");
const { TooltipProvider } = await import("@/components/ui/tooltip");

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  // A desktop with a mouse: wide (not the mobile sheet) and a fine pointer.
  window.matchMedia = ((query: string) => ({
    matches: query.includes("pointer: fine"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(cleanup);

const everyPage = new Proxy({}, { get: () => true }) as never;

function shell(ui: React.ReactNode, { open = true } = {}) {
  return render(
    <TooltipProvider>
      <SidebarProvider defaultOpen={open}>{ui}</SidebarProvider>
    </TooltipProvider>,
  );
}

async function hintOf(el: HTMLElement): Promise<string> {
  await act(async () => el.focus());
  const text = (await screen.findByRole("tooltip")).textContent ?? "";
  await act(async () => el.blur());
  return text;
}

describe("sidebar links", () => {
  for (const open of [true, false]) {
    it(`each explains its page with the sidebar ${open ? "expanded" : "collapsed"}`, async () => {
      shell(<SidebarNav caps={everyPage} />, { open });
      const links = screen.getAllByRole("link");
      expect(links.length).toBeGreaterThan(5);
      for (const link of links) {
        const label = link.textContent!.trim();
        const hint = await hintOf(link);
        expect(hint.length, label).toBeGreaterThan(label.length);
        expect(hint, label).not.toBe(label);
      }
      // One focus round-trip per link, ten links: more than the 5 s default
      // when the whole suite runs in parallel.
    }, 20_000);
  }
});

describe("menu toggle", () => {
  it("is named in Romanian after what it will do", () => {
    shell(<SidebarTrigger />, { open: true });
    expect(screen.getByRole("button", { name: "Restrânge meniul" })).toBeTruthy();
    cleanup();
    shell(<SidebarTrigger />, { open: false });
    expect(screen.getByRole("button", { name: "Extinde meniul" })).toBeTruthy();
  });
});

describe("user card", () => {
  it("keeps the member's name as its accessible name on the icon rail", async () => {
    shell(<UserCard />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("aria-label")).toBe("Ana Pop");
    expect(await hintOf(link)).toMatch(/profil/i);
  });
});

describe("cabinet switcher", () => {
  it("says what switching does", async () => {
    shell(<OrgSwitcher />);
    expect(await hintOf(screen.getByRole("button", { name: /cabinetul/i }))).toMatch(
      /alt cabinet/,
    );
  });
});
