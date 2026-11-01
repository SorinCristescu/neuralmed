// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Contextual hints on Organizație, Profil and Documentație (#202): a page in
// the documentation tree shows its own description, not its title again.

vi.mock("next/navigation", () => ({
  usePathname: () => "/documentatie",
}));

const { DocsTree } = await import("@/components/features/docs/DocsTree");
const { TooltipProvider } = await import("@/components/ui/tooltip");

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("pointer: fine"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(cleanup);

describe("DocsTree", () => {
  it("shows a page's description as its hint", async () => {
    render(
      <TooltipProvider>
        <DocsTree
          tree={{
            name: "Documentație",
            children: [
              {
                type: "page",
                name: "Ce este simulat",
                url: "/documentatie/demo/ce-este-simulat",
                description: "Ce nu iese niciodată din cabinetul demo și ce vedeți în loc.",
              },
            ],
          } as never}
        />
      </TooltipProvider>,
    );
    await act(async () => screen.getByRole("link", { name: "Ce este simulat" }).focus());
    expect((await screen.findByRole("tooltip")).textContent).toMatch(/^Ce nu iese niciodată/);
  });
});
