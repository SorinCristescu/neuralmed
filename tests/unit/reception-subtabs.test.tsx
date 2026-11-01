// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Organizație › Recepție on subtabs (7.8): Stare, Număr, Voce, Cuvinte-cheie,
// Trimitere formulare, Mutări și anulări, Tablete. Număr and Voce each save on
// their own. On the demo, the cabinet's line is a real cabinet's setup: shown,
// locked, with a note; the greeting and the voice stay editable.

const actions = vi.hoisted(() => ({
  getReceptionSettings: vi.fn(),
  getReceptionVoices: vi.fn(),
  saveReceptionSettings: vi.fn(),
  saveReceptionGreeting: vi.fn(),
  saveReceptionVoice: vi.fn(),
}));
vi.mock("@/features/reception/server/receptionActions", () => actions);
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

// The other cards fetch on their own; here they only need to show up.
vi.mock("@/components/features/reception/TriageKeywordsCard", () => ({ TriageKeywordsCard: () => <p>card cuvinte</p> }));
vi.mock("@/components/features/reception/FormDispatchCard", () => ({ FormDispatchCard: () => <p>card formulare</p> }));
vi.mock("@/components/features/reception/SelfServiceWindowCard", () => ({ SelfServiceWindowCard: () => <p>card mutări</p> }));
vi.mock("@/components/features/reception/LateArrivalCard", () => ({ LateArrivalCard: () => <p>card întârzieri</p> }));
vi.mock("@/components/features/kiosk/KioskDevicesCard", () => ({ KioskDevicesCard: () => <p>card tablete</p> }));
vi.mock("@/components/features/demo/DemoCallCard", () => ({ DemoCallCard: () => null }));

import { ReceptionSubtabs } from "@/components/features/reception/ReceptionSubtabs";

const base = {
  realPhone: "+40722123456",
  twilioNumber: null,
  carrier: null,
  forwardingVerified: false,
  aiReceptionEnabled: false,
  noAnswerSeconds: 20,
  greetingName: "Cabinet Test",
  voiceId: null,
  forwarding: [],
  canManage: true,
  demo: false,
};

const disabled = (el: HTMLElement) =>
  el.hasAttribute("disabled") || el.hasAttribute("data-disabled") || el.getAttribute("aria-disabled") === "true";

function renderAt(section?: string) {
  window.history.replaceState(null, "", section ? `/account?tab=receptie&sectiune=${section}` : "/account?tab=receptie");
  return render(
    <ReceptionSubtabs
      isAdmin
      triage={{ seeded: [], extraKeywords: [] } as never}
      dispatch={{} as never}
    />,
  );
}

beforeEach(() => {
  actions.getReceptionSettings.mockResolvedValue(base);
  actions.getReceptionVoices.mockResolvedValue([]);
  actions.saveReceptionSettings.mockResolvedValue({ ok: true });
  actions.saveReceptionGreeting.mockResolvedValue({ ok: true });
  actions.saveReceptionVoice.mockResolvedValue({ ok: true });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ReceptionSubtabs", () => {
  it("shows the seven subtabs and opens on Stare", async () => {
    renderAt();
    const list = await screen.findByRole("tablist", { name: "Secțiunile recepției" });
    expect(within(list).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Stare",
      "Număr",
      "Voce",
      "Cuvinte-cheie",
      "Trimitere formulare",
      "Mutări și anulări",
      "Tablete",
    ]);
    expect(await screen.findByText("Starea recepției AI")).toBeTruthy();
  });

  it("opens the subtab the URL names", async () => {
    renderAt("mutari");
    expect(await screen.findByText("card mutări")).toBeTruthy();
    expect(screen.getByText("card întârzieri")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Organizație › Prețuri" })).toBeTruthy();
  });

  it("Număr saves the line only, keeping the greeting", async () => {
    renderAt("numar");
    fireEvent.change(await screen.findByLabelText("Secunde până la redirecționare"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvează" }));
    await waitFor(() =>
      expect(actions.saveReceptionSettings).toHaveBeenCalledWith(
        expect.objectContaining({ noAnswerSeconds: 25, greetingName: "Cabinet Test" }),
      ),
    );
    expect(actions.saveReceptionGreeting).not.toHaveBeenCalled();
    expect(actions.saveReceptionVoice).not.toHaveBeenCalled();
  });

  it("Voce saves the greeting on its own", async () => {
    renderAt("voce");
    fireEvent.change(await screen.findByLabelText("Cum se prezintă asistentul"), { target: { value: "Cabinet Nou" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvează" }));
    await waitFor(() => expect(actions.saveReceptionGreeting).toHaveBeenCalledWith({ greetingName: "Cabinet Nou" }));
    expect(actions.saveReceptionSettings).not.toHaveBeenCalled();
  });

  it("on the demo, Număr is locked with a note and no save; Voce stays editable", async () => {
    actions.getReceptionSettings.mockResolvedValue({ ...base, demo: true });
    renderAt("numar");
    expect(disabled(await screen.findByLabelText("Telefon"))).toBe(true);
    expect(disabled(screen.getByLabelText("Secunde până la redirecționare"))).toBe(true);
    expect(disabled(screen.getByRole("combobox", { name: "Operator" }))).toBe(true);
    expect(screen.getByText(/setările unui cabinet real/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Salvează" })).toBeNull();

    cleanup();
    renderAt("voce");
    expect(disabled(await screen.findByLabelText("Cum se prezintă asistentul"))).toBe(false);
  });

  it("a member who is not an administrator does not get the keyword and form subtabs", async () => {
    window.history.replaceState(null, "", "/account?tab=receptie");
    render(<ReceptionSubtabs isAdmin={false} triage={null} dispatch={null} />);
    const list = await screen.findByRole("tablist", { name: "Secțiunile recepției" });
    expect(within(list).queryByRole("tab", { name: "Cuvinte-cheie" })).toBeNull();
    expect(within(list).queryByRole("tab", { name: "Trimitere formulare" })).toBeNull();
  });

  it("a link to an admin subtab opens it while the page still loads who the member is", async () => {
    window.history.replaceState(null, "", "/account?tab=receptie&sectiune=cuvinte-cheie");
    const { rerender } = render(<ReceptionSubtabs isAdmin={null} triage={null} dispatch={null} />);
    const tab = await screen.findByRole("tab", { name: "Cuvinte-cheie" });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    rerender(<ReceptionSubtabs isAdmin triage={{ seeded: [], extraKeywords: [] } as never} dispatch={null} />);
    expect(await screen.findByText("card cuvinte")).toBeTruthy();
  });
});
