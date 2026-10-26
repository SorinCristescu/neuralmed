// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

import { completeForm, kioskPoll } from "@/app/(kiosk)/kiosk/actions";
import { KioskSurface } from "@/components/features/kiosk/KioskSurface";

// The reception tablet, handed to a minor's Aparținător (#40): it names the
// child and says who signs. The screens without a session name nobody.

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const schema = { title: "Consimțământ contact", locale: "ro" as const, fields: [] };
const DECLARATION =
  "Ca aparținător (mamă), semnez acest consimțământ în numele pacientului minor Andrei Toma. Declarațiile de mai jos îl privesc pe pacient.";
const live = (forChild: string | null) => ({
  state: "live" as const,
  secondsLeft: 600,
  forChild,
  guardianDeclaration: forChild ? DECLARATION : null,
  forms: [{ id: "f1", isConsent: true, title: "Consimțământ contact", schema }],
});

describe("KioskSurface for a minor", () => {
  it("titles the list with the child and says the Aparținător signs", () => {
    render(<KioskSurface initial={live("Andrei")} />);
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

  it("names nobody once the session is over or locked", async () => {
    for (const next of [{ state: "idle" as const }, { state: "locked" as const }]) {
      cleanup();
      vi.useFakeTimers();
      vi.mocked(kioskPoll).mockResolvedValue(next);
      const { container } = render(<KioskSurface initial={live("Andrei")} />);
      expect(container.textContent).toContain("Andrei");
      // The next poll finds the session over (or locked).
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(container.textContent).not.toContain("Andrei");
      vi.useRealTimers();
    }
  });
});

// #46: on the tablet too, the Aparținător ticks the declaration before signing.
describe("KioskSurface: the Aparținător's declaration", () => {
  it("holds a minor's consent back until it is ticked, then sends it", async () => {
    vi.mocked(completeForm).mockResolvedValue({ ok: true });
    render(<KioskSurface initial={live("Andrei")} />);
    fireEvent.click(screen.getByRole("button", { name: "Completează" }));
    const agree = screen.getByRole("button", { name: "Sunt de acord" }) as HTMLButtonElement;
    await act(async () => {});
    expect(agree.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: DECLARATION }));
    await waitFor(() => expect(agree.disabled).toBe(false));
    fireEvent.click(agree);
    await waitFor(() =>
      expect(completeForm).toHaveBeenCalledWith(expect.objectContaining({ assignmentId: "f1", guardianDeclared: true })),
    );
  });

  it("asks nothing of an adult", () => {
    render(<KioskSurface initial={live(null)} />);
    fireEvent.click(screen.getByRole("button", { name: "Completează" }));
    expect(screen.queryByText(/semnez acest consimțământ în numele/)).toBeNull();
  });
});
