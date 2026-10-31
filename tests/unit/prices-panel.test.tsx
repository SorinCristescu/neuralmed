// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Organizație › Prețuri (7.7): the visit types, editable after onboarding,
// and the switch that lets the Recepția AI say their prices.

const getPricesView = vi.fn();
const saveVisitType = vi.fn();
const setVisitTypeActive = vi.fn();
const deleteVisitTypeSetting = vi.fn();
const setPriceDisclosure = vi.fn();
vi.mock("@/features/visit-types/server/actions", () => ({
  getPricesView: () => getPricesView(),
  saveVisitType: (i: unknown) => saveVisitType(i),
  setVisitTypeActive: (i: unknown) => setVisitTypeActive(i),
  deleteVisitTypeSetting: (i: unknown) => deleteVisitTypeSetting(i),
  setPriceDisclosure: (i: unknown) => setPriceDisclosure(i),
}));
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

// jsdom has no ResizeObserver; the Radix switch measures its thumb with one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

import { PricesPanel } from "@/components/features/settings/PricesPanel";

const type = (over: Record<string, unknown>) => ({
  id: "vt1",
  name: "Consultație cardiologie",
  specialty: "cardiologie",
  durationMin: 30,
  priceCents: 30000,
  onlineBooking: false,
  active: true,
  noteTemplateId: null,
  intakeTemplateId: null,
  appointmentCount: 0,
  ...over,
});

beforeEach(() => {
  getPricesView.mockResolvedValue({
    visitTypes: [
      type({}),
      type({ id: "vt2", name: "Control", priceCents: 15050, onlineBooking: true, appointmentCount: 3 }),
      type({ id: "vt3", name: "Serviciu retras", active: false, appointmentCount: 2 }),
    ],
    templates: [],
    disclosePrices: false,
  });
  saveVisitType.mockResolvedValue({ ok: true, id: "new" });
  setPriceDisclosure.mockResolvedValue({ ok: true });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PricesPanel", () => {
  it("lists every visit type with its duration, price, online and state", async () => {
    render(<PricesPanel />);
    const row = await screen.findByRole("row", { name: /Control/ });
    expect(within(row).getByText("150,50 lei")).toBeTruthy();
    expect(within(row).getByText("Online")).toBeTruthy();
    expect(within(screen.getByRole("row", { name: /Serviciu retras/ })).getByText("Inactiv")).toBeTruthy();
  });

  it("the switch lets the Recepția AI say the prices", async () => {
    render(<PricesPanel />);
    fireEvent.click(await screen.findByRole("switch", { name: "Recepția AI poate comunica prețurile" }));
    await waitFor(() => expect(setPriceDisclosure).toHaveBeenCalledWith({ on: true }));
  });

  it("a new visit type is saved with its price in bani", async () => {
    render(<PricesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Tip de vizită nou" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Denumire"), { target: { value: "Ecografie" } });
    fireEvent.change(within(dialog).getByLabelText("Preț (lei)"), { target: { value: "250,50" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Salvează" }));
    await waitFor(() =>
      expect(saveVisitType).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Ecografie", priceCents: 25050, durationMin: 30, active: true, onlineBooking: false }),
      ),
    );
  });

  it("a price that is not an amount is refused before saving", async () => {
    render(<PricesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Tip de vizită nou" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Denumire"), { target: { value: "Ecografie" } });
    fireEvent.change(within(dialog).getByLabelText("Preț (lei)"), { target: { value: "abc" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Salvează" }));
    expect(await within(dialog).findByText(/sumă în lei/)).toBeTruthy();
    expect(saveVisitType).not.toHaveBeenCalled();
  });

  it("a used visit type cannot be deleted from its dialog, only deactivated", async () => {
    render(<PricesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifică Control" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("button", { name: "Șterge" })).toBeNull();
    expect(within(dialog).getByText(/3 programări/)).toBeTruthy();
    expect(within(dialog).getByRole("switch", { name: "Activ" })).toBeTruthy();
  });

  it("an unused visit type can be deleted", async () => {
    deleteVisitTypeSetting.mockResolvedValue({ ok: true });
    render(<PricesPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Modifică Consultație cardiologie" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Șterge" }));
    await waitFor(() => expect(deleteVisitTypeSetting).toHaveBeenCalledWith({ id: "vt1" }));
  });

  it("renders nothing for a member who is not an administrator", async () => {
    getPricesView.mockResolvedValue(null);
    const { container } = render(<PricesPanel />);
    await waitFor(() => expect(getPricesView).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
