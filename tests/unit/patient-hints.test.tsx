// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Contextual hints on the patient pages (#198): status badges explain
// themselves, and the issued document's hash moves from a native title into
// the shared hint, where the full 64 characters can wrap.

vi.mock("server-only", () => ({}));

const { StatusPill } = await import("@/components/features/patients/record-ui");
const { IssuedDocumentsPanel } = await import("@/components/features/documents/IssuedDocumentsPanel");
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

const inShell = (ui: React.ReactNode) => render(<TooltipProvider>{ui}</TooltipProvider>);

async function hover(el: HTMLElement) {
  await act(async () => {
    fireEvent.pointerMove(el, { pointerType: "mouse" });
  });
  return (await screen.findByRole("tooltip")).textContent ?? "";
}

describe("StatusPill", () => {
  it("explains its status when given a hint", async () => {
    inShell(<StatusPill hint="Schița e gata de verificat și confirmat">Schiță gata</StatusPill>);
    expect(await hover(screen.getByText("Schiță gata"))).toMatch(/verificat și confirmat/);
  });
});

describe("IssuedDocumentsPanel", () => {
  it("shows the full hash in a hint, not a native title", async () => {
    const sha = "a".repeat(64);
    inShell(
      <IssuedDocumentsPanel
        documents={[
          { id: "d", title: "Rețetă", visitId: null, byteSize: 1000, sha256: sha, issuedAt: "2026-11-01T10:00:00Z" },
        ]}
      />,
    );
    const short = screen.getByText(sha.slice(0, 12)).parentElement!;
    expect(short.getAttribute("title")).toBeNull();
    expect(await hover(short)).toContain(sha);
  });
});
