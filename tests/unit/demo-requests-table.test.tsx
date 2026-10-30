// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  sendDemoAccess: vi.fn(),
  revokeDemoAccessAction: vi.fn(),
  deleteDemoRequestAction: vi.fn(),
}));
vi.mock("@/features/platform/server/demoActions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { DemoRequestsTable } from "@/components/features/platform/DemoRequestsTable";
import type { DemoBookingRow } from "@/features/platform/server/demo";

// Baze de date → Cereri demo: the type / status / signal filters narrow the
// rows, the signals column flags repeated requests, and the eye button opens
// everything the form sent, with the demo access actions.

// Radix Select calls DOM APIs jsdom lacks.
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => undefined;
});

afterEach(cleanup);

const base: Omit<DemoBookingRow, "id" | "practiceName" | "email" | "demoType"> = {
  contactName: "Dr. Test",
  phone: null,
  address: null,
  city: "București",
  preferredDates: [],
  preferredSlots: [],
  message: null,
  status: "new",
  createdAt: "2026-10-21T10:00:00.000Z",
  linkedToCampaign: false,
  access: null,
};

const rows: DemoBookingRow[] = [
  { ...base, id: "1", practiceName: "Cabinet Link", email: "a@x.ro", demoType: "link" },
  { ...base, id: "2", practiceName: "Cabinet Online", email: "b@x.ro", demoType: "online", preferredDates: ["2026-10-22"], preferredSlots: ["09-12"] },
  { ...base, id: "3", practiceName: "Cabinet Vizită", email: "b@x.ro", demoType: "onsite", address: "Str. X 1", preferredDates: ["2026-10-23"], status: "confirmed", message: "Vrem să vedem recepția." },
];

const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
// Opens the labelled dropdown and returns its options.
const open = (label: string) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: "Enter" });
  return screen.getAllByRole("option").map((o) => o.textContent);
};
const choose = (label: string, option: RegExp) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};

describe("DemoRequestsTable", () => {
  it("filters by demo type, with counts on the options", () => {
    render(<DemoRequestsTable rows={rows} />);
    expect(bodyRows()).toHaveLength(3);
    expect(open("Tip demo")).toEqual(["Toate · 3", "Doar link · 1", "Online · 1", "La cabinet · 1"]);
    fireEvent.keyDown(screen.getByRole("option", { name: /La cabinet/ }), { key: "Enter" });
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText("Cabinet Vizită")).toBeTruthy();
    expect(screen.queryByText("Link cabinet demo + vizită la cabinet")).toBeNull();
  });

  it("filters by status and by signal", () => {
    render(<DemoRequestsTable rows={rows} />);
    choose("Stare", /Nouă/);
    expect(bodyRows()).toHaveLength(2);

    choose("Stare", /Toate/);
    choose("Semnale", /Cerere repetată/);
    expect(bodyRows().map((r) => r.textContent)).toEqual([
      expect.stringContaining("Cabinet Online"),
      expect.stringContaining("Cabinet Vizită"),
    ]);
  });

  it("says so when no request matches", () => {
    render(<DemoRequestsTable rows={rows} />);
    choose("Tip demo", /Doar link/);
    choose("Stare", /Confirmată/);
    expect(screen.getByText("Nicio cerere pentru filtrele alese.")).toBeTruthy();
  });

  it("keeps the row short and shows the rest in the details dialog", () => {
    render(<DemoRequestsTable rows={rows} />);
    const headers = within(screen.getByRole("table")).getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Cabinet", "Tip demo", "Semnale", "Persoana de contact", "E-mail", "Telefon", "Oraș", "Acțiuni"]);
    expect(screen.queryByText("Str. X 1")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Vezi cererea Cabinet Vizită" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Cabinet Vizită" })).toBeTruthy();
    expect(within(dialog).getByText("Str. X 1")).toBeTruthy();
    expect(within(dialog).getByText("Link cabinet demo + vizită la cabinet")).toBeTruthy();
    expect(within(dialog).getByText("Confirmată")).toBeTruthy();
    expect(within(dialog).getByText("Vrem să vedem recepția.")).toBeTruthy();
    expect(within(dialog).getByText("Cerere repetată")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Dezactivează linkul de acces" })).toBeTruthy();
  });

  it("searches the practice, the contact person and the email, ignoring diacritics", () => {
    render(<DemoRequestsTable rows={rows} />);
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "vizita" } });
    expect(bodyRows()).toHaveLength(1);
    fireEvent.change(search, { target: { value: "B@X.RO" } });
    expect(bodyRows()).toHaveLength(2);
    fireEvent.change(search, { target: { value: "nimeni" } });
    expect(screen.getByText("Nicio cerere pentru „nimeni” cu filtrele alese.")).toBeTruthy();
  });

  it("sorts by date or by practice name", () => {
    // Received: Online on the 21st, Vizită on the 22nd, Link on the 23rd.
    const day = { "1": "23", "2": "21", "3": "22" } as Record<string, string>;
    const dated = rows.map((r) => ({ ...r, createdAt: `2026-10-${day[r.id]}T10:00:00.000Z` }));
    render(<DemoRequestsTable rows={dated} />);
    const names = () => bodyRows().map((r) => (r as HTMLTableRowElement).cells[0].textContent);
    expect(names()).toEqual(["Cabinet Link", "Cabinet Vizită", "Cabinet Online"]);
    choose("Sortare", /Cele mai vechi/);
    expect(names()).toEqual(["Cabinet Online", "Cabinet Vizită", "Cabinet Link"]);
    choose("Sortare", /Cabinet A–Z/);
    expect(names()).toEqual(["Cabinet Link", "Cabinet Online", "Cabinet Vizită"]);
  });

  it("issues the access from the dialog and shows the link to copy when e-mail is off", async () => {
    actions.sendDemoAccess.mockResolvedValue({
      ok: true,
      kind: "new",
      link: "https://app.test/demo/acces/abc.def",
      expiresAt: "2026-11-04T10:00:00.000Z",
      emailed: false,
      email: { to: "a@x.ro", subject: "Acces", text: "Intrați aici" },
    });
    render(<DemoRequestsTable rows={rows} />);
    fireEvent.click(screen.getByRole("button", { name: "Vezi cererea Cabinet Link" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Neemis")).toBeTruthy();
    // Nothing to revoke yet.
    expect((within(dialog).getByRole("button", { name: "Dezactivează linkul de acces" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(dialog).getByRole("button", { name: "Trimite acces demo" }));
    // Asks first.
    expect(actions.sendDemoAccess).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Trimite accesul" }));
    await waitFor(() => expect(within(dialog).getByText("https://app.test/demo/acces/abc.def")).toBeTruthy());
    expect(actions.sendDemoAccess).toHaveBeenCalledWith({ requestId: "1" });
    expect(within(dialog).getByRole("link", { name: "Scrie e-mailul" }).getAttribute("href")).toMatch(/^mailto:a%40x\.ro\?subject=Acces/);
  });

  it("offers «Trimite oricum» when the e-mail already had 2 accesses, and sends on confirm", async () => {
    actions.sendDemoAccess
      .mockResolvedValueOnce({ ok: false, cap: true, message: "Adresa a primit deja 2 accesuri…" })
      .mockResolvedValueOnce({
        ok: true,
        kind: "new",
        link: "https://app.test/demo/acces/new.one",
        expiresAt: "2026-11-04T10:00:00.000Z",
        emailed: true,
        email: { to: "a@x.ro", subject: "Acces", text: "Intrați aici" },
      });
    render(<DemoRequestsTable rows={rows} />);
    fireEvent.click(screen.getByRole("button", { name: "Vezi cererea Cabinet Link" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Trimite acces demo" }));
    fireEvent.click(screen.getByRole("button", { name: "Trimite accesul" }));
    const anyway = await screen.findByRole("button", { name: "Trimite oricum" });
    fireEvent.click(anyway);
    await waitFor(() => expect(within(dialog).getByText("https://app.test/demo/acces/new.one")).toBeTruthy());
    expect(actions.sendDemoAccess).toHaveBeenLastCalledWith({ requestId: "1", override: true });
  });

  it("marks an active access in the row and lets the team revoke it", async () => {
    actions.revokeDemoAccessAction.mockResolvedValue({ ok: true });
    const access = {
      id: "acc-1",
      state: "active" as const,
      expiresAt: "2026-11-04T10:00:00.000Z",
      createdAt: "2026-10-21T10:00:00.000Z",
      firstUsedAt: null,
      sentCount: 1,
    };
    render(<DemoRequestsTable rows={[{ ...rows[0], access }]} />);
    expect(within(screen.getByRole("table")).getByText(/^Acces · /)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Vezi cererea Cabinet Link" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Retrimite linkul" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Dezactivează linkul de acces" }));
    expect(actions.revokeDemoAccessAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dezactivează linkul" }));
    await waitFor(() => expect(actions.revokeDemoAccessAction).toHaveBeenCalledWith({ accessId: "acc-1" }));
  });

  it("deletes a request from its row, after a confirmation that names it", async () => {
    actions.deleteDemoRequestAction.mockResolvedValue({ ok: true });
    render(<DemoRequestsTable rows={rows} />);
    fireEvent.click(screen.getByRole("button", { name: "Șterge cererea Cabinet Link" }));
    const confirm = screen.getByRole("dialog");
    expect(within(confirm).getByText("Ștergeți cererea?")).toBeTruthy();
    expect(within(confirm).getByText("Cabinet Link")).toBeTruthy();
    expect(actions.deleteDemoRequestAction).not.toHaveBeenCalled();

    // The footer's „Închide” (the X carries the same name).
    const footer = confirm.querySelector('[data-slot="nm-dialog-footer"]') as HTMLElement;
    fireEvent.click(within(footer).getByRole("button", { name: "Închide" }));
    expect(actions.deleteDemoRequestAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Șterge cererea Cabinet Link" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Șterge cererea" }));
    await waitFor(() => expect(actions.deleteDemoRequestAction).toHaveBeenCalledWith({ id: "1" }));
    // The row goes at once, without a page refresh.
    await waitFor(() => expect(screen.queryByText("Cabinet Link")).toBeNull());
    expect(bodyRows()).toHaveLength(2);
  });
});
