// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/(kiosk)/kiosk/actions", () => ({
  kioskPoll: vi.fn(),
  keepAlive: vi.fn(),
  completeForm: vi.fn(),
  enrol: vi.fn(),
  scanCode: vi.fn(),
}));
vi.mock("@/components/features/kiosk/KioskScanner", () => ({ KioskScanner: () => null }));
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { KioskSurface } from "@/components/features/kiosk/KioskSurface";

// The reception tablet, handed to a minor's Aparținător (#40): it names the
// child and says who signs. The screens without a session name nobody.

afterEach(cleanup);

const schema = { title: "Consimțământ contact", locale: "ro" as const, fields: [] };
const live = (forChild: { child: string; guardianName: string | null } | null) => ({
  state: "live" as const,
  secondsLeft: 600,
  forChild,
  forms: [{ id: "f1", isConsent: true, title: "Consimțământ contact", schema }],
});

describe("KioskSurface for a minor", () => {
  it("titles the list with the child and says the Aparținător signs", () => {
    render(<KioskSurface initial={live({ child: "Andrei", guardianName: "Elena Toma" })} />);
    expect(screen.getByRole("heading", { name: "Formularele pentru Andrei" })).toBeTruthy();
    expect(screen.getByText("Consimțământ · se semnează de aparținător")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Completează" }));
    expect(screen.getByText("Se semnează de aparținător. Citiți textul înainte de a fi de acord.")).toBeTruthy();
  });

  it("keeps speaking to an adult patient as before", () => {
    render(<KioskSurface initial={live(null)} />);
    expect(screen.getByRole("heading", { name: "Formularele dumneavoastră" })).toBeTruthy();
    expect(screen.getByText("Consimțământ · se semnează personal de dumneavoastră")).toBeTruthy();
  });

  it("names nobody once the session is over", () => {
    for (const initial of [{ state: "idle" as const }, { state: "locked" as const }]) {
      cleanup();
      const { container } = render(<KioskSurface initial={initial} />);
      expect(container.textContent).not.toContain("Andrei");
    }
  });
});
