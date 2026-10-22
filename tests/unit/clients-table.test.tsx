// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  setClientService: vi.fn(async (input: unknown) => ({ ok: true as const, input })),
  setDemoService: vi.fn(async (input: unknown) => ({ ok: true as const, input })),
}));
vi.mock("@/features/platform/server/serviceSwitchActions", () => actions);
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { ClientsTable } from "@/components/features/platform/ClientsTable";
import type { ClientRow } from "@/features/platform/server/clients";

// Platform → Clienți: search across name/contact/city, status filter, sort,
// and the Voce / WhatsApp switches (0103) — one pair per client plus «Demo».

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
});
afterEach(cleanup);

const base: Omit<ClientRow, "id" | "name" | "onboardingState" | "city" | "createdAt"> = {
  specialty: "Medicină de familie",
  subscriptionTier: "trial",
  contactEmail: null,
  contactPhone: null,
  county: null,
  memberCount: 1,
  voiceEnabled: true,
  whatsappEnabled: true,
};
const clients: ClientRow[] = [
  { ...base, id: "1", name: "Cabinet Ana", onboardingState: "active", city: "Brașov", createdAt: new Date("2026-10-01") },
  {
    ...base,
    id: "2",
    name: "Cabinet Bogdan",
    onboardingState: "created",
    city: "Iași",
    createdAt: new Date("2026-10-02"),
    whatsappEnabled: false,
  },
];

const names = () =>
  within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(2) // header, then the pinned «Demo» row
    .map((r) => (r as HTMLTableRowElement).cells[1].textContent);
const choose = (label: string, option: RegExp) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};

describe("ClientsTable", () => {
  it("searches the city without diacritics", () => {
    render(<ClientsTable clients={clients} demo={{ voice: true, whatsapp: true }} canEditServices />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "brasov" } });
    expect(names()).toEqual([expect.stringContaining("Cabinet Ana")]);
  });

  it("filters by status and sorts", () => {
    render(<ClientsTable clients={clients} demo={{ voice: true, whatsapp: true }} canEditServices />);
    expect(names()).toEqual([expect.stringContaining("Bogdan"), expect.stringContaining("Ana")]);
    choose("Sortare", /Nume/);
    expect(names()).toEqual([expect.stringContaining("Ana"), expect.stringContaining("Bogdan")]);
    choose("Status", /Date cabinet/);
    expect(names()).toEqual([expect.stringContaining("Bogdan")]);
  });
});

describe("ClientsTable — Voce / WhatsApp switches", () => {
  beforeEach(() => {
    actions.setClientService.mockClear();
    actions.setDemoService.mockClear();
  });

  it("shows each client's switches and the demo's, as stored", () => {
    render(<ClientsTable clients={clients} demo={{ voice: false, whatsapp: true }} canEditServices />);
    expect(screen.getByRole("switch", { name: "WhatsApp — Cabinet Bogdan" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "Voce — Cabinet Bogdan" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("switch", { name: "Voce — Cabinetul demo" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: "WhatsApp — Cabinetul demo" }).getAttribute("aria-checked")).toBe("true");
  });

  it("turns a client's WhatsApp off through the platform action", async () => {
    render(<ClientsTable clients={clients} demo={{ voice: true, whatsapp: true }} canEditServices />);
    fireEvent.click(screen.getByRole("switch", { name: "WhatsApp — Cabinet Ana" }));
    expect(actions.setClientService).toHaveBeenCalledWith({ practiceId: "1", service: "whatsapp", enabled: false });
    expect(actions.setDemoService).not.toHaveBeenCalled();
  });

  it("turns the demo's voice off through the demo action", () => {
    render(<ClientsTable clients={clients} demo={{ voice: true, whatsapp: true }} canEditServices />);
    fireEvent.click(screen.getByRole("switch", { name: "Voce — Cabinetul demo" }));
    expect(actions.setDemoService).toHaveBeenCalledWith({ service: "voice", enabled: false });
  });

  it("locks the switches for staff who may only look", () => {
    render(<ClientsTable clients={clients} demo={{ voice: true, whatsapp: true }} canEditServices={false} />);
    for (const s of screen.getAllByRole("switch")) expect((s as HTMLButtonElement).disabled).toBe(true);
  });
});
