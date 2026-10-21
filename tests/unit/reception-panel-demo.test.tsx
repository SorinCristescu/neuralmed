// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Demo deployment: the cabinet's own line (phone, carrier, ring time) belongs
// to a REAL cabinet's setup, so it is shown but locked, with a note saying
// so. The greeting and the voice are what a demo call actually uses, so they
// stay editable and save without asking for a phone number.

const actions = vi.hoisted(() => ({
  getReceptionSettings: vi.fn(),
  getReceptionVoices: vi.fn(),
  saveReceptionSettings: vi.fn(),
  saveReceptionGreeting: vi.fn(),
  saveReceptionVoice: vi.fn(),
}));
vi.mock("@/features/reception/server/receptionActions", () => actions);
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { ReceptionPanel } from "@/components/features/reception/ReceptionPanel";

const base = {
  realPhone: "",
  twilioNumber: null,
  carrier: null,
  forwardingVerified: false,
  aiReceptionEnabled: false,
  noAnswerSeconds: 20,
  greetingName: "",
  voiceId: null,
  forwarding: [],
  canManage: true,
};

const disabled = (el: HTMLElement) =>
  el.hasAttribute("disabled") || el.hasAttribute("data-disabled") || el.getAttribute("aria-disabled") === "true";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ReceptionPanel on the demo deployment", () => {
  it("locks the cabinet line, explains why, and saves only the greeting", async () => {
    actions.getReceptionSettings.mockResolvedValue({ ...base, demo: true });
    actions.getReceptionVoices.mockResolvedValue([]);
    actions.saveReceptionGreeting.mockResolvedValue({ ok: true });

    render(<ReceptionPanel />);
    const phone = await screen.findByLabelText("Telefon");
    expect(disabled(phone)).toBe(true);
    expect(disabled(screen.getByLabelText("Secunde până la redirecționare"))).toBe(true);
    expect(disabled(screen.getByRole("combobox", { name: "Operator" }))).toBe(true);
    expect(screen.getByText(/setările unui cabinet real/i)).toBeTruthy();

    const greeting = screen.getByLabelText("Cum se prezintă asistentul");
    expect(disabled(greeting)).toBe(false);
    fireEvent.change(greeting, { target: { value: "Cabinet Demo Cardiologie" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvează" }));

    await waitFor(() =>
      expect(actions.saveReceptionGreeting).toHaveBeenCalledWith({ greetingName: "Cabinet Demo Cardiologie" }),
    );
    expect(actions.saveReceptionSettings).not.toHaveBeenCalled();
  });

  it("keeps the line editable in the real app", async () => {
    actions.getReceptionSettings.mockResolvedValue({ ...base, demo: false });
    actions.getReceptionVoices.mockResolvedValue([]);
    render(<ReceptionPanel />);
    expect(disabled(await screen.findByLabelText("Telefon"))).toBe(false);
    expect(screen.queryByText(/setările unui cabinet real/i)).toBeNull();
  });
});
