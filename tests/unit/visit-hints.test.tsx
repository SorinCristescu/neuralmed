// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Contextual hints in the consultation (#199): a disabled start says why.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));
vi.mock("@/features/scribe/server/actions", () => ({
  startCapture: async () => ({ ok: true }),
  startManualVisit: async () => ({ ok: true }),
}));

const { StartVisitButton } = await import("@/components/features/scribe/StartVisitButton");
const { TooltipProvider } = await import("@/components/ui/tooltip");

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("pointer: fine"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(cleanup);

describe("StartVisitButton", () => {
  it("says the missing audio consent is why recording cannot start", async () => {
    render(
      <TooltipProvider>
        <StartVisitButton
          patientId="p"
          visitTypes={[{ id: "vt", name: "Consultație", durationMin: 30 }] as never}
          hasAudioConsent={false}
        />
      </TooltipProvider>,
    );
    await act(async () => screen.getByRole("button", { name: "Începe consultația" }).click());
    const start = screen.getByRole("button", { name: "Pornește captura" });
    expect((start as HTMLButtonElement).disabled).toBe(true);
    await act(async () => start.parentElement!.focus());
    expect((await screen.findByRole("tooltip")).textContent).toMatch(/consimțământ/);
  });
});
