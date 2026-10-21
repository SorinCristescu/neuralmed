// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlatformSidebar } from "@/components/features/platform-nav/PlatformSidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";

// The logo in the platform sidebar leads to the landing page, like the
// practice shell's.

vi.mock("@/components/features/platform-nav/PlatformSidebarNav", () => ({ PlatformSidebarNav: () => null }));
vi.mock("@/components/features/user/user-card", () => ({ UserCard: () => null }));

afterEach(cleanup);

// SidebarProvider asks whether the viewport is mobile; jsdom has no matchMedia.
window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;

describe("PlatformSidebar", () => {
  it("links the logo to the landing page", () => {
    const { container } = render(
      <TooltipProvider>
        <SidebarProvider>
          <PlatformSidebar caps={{} as never} />
        </SidebarProvider>
      </TooltipProvider>,
    );
    const links = [...container.querySelectorAll('[data-sidebar="header"] a')];
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) expect(a.getAttribute("href")).toBe("/");
  });
});
