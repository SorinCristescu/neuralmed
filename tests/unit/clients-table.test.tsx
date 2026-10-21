// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { ClientsTable } from "@/components/features/platform/ClientsTable";
import type { ClientRow } from "@/features/platform/server/clients";

// Platform → Clienți: search across name/contact/city, status filter, sort.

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
};
const clients: ClientRow[] = [
  { ...base, id: "1", name: "Cabinet Ana", onboardingState: "active", city: "Brașov", createdAt: new Date("2026-10-01") },
  { ...base, id: "2", name: "Cabinet Bogdan", onboardingState: "created", city: "Iași", createdAt: new Date("2026-10-02") },
];

const names = () =>
  within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((r) => (r as HTMLTableRowElement).cells[1].textContent);
const choose = (label: string, option: RegExp) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};

describe("ClientsTable", () => {
  it("searches the city without diacritics", () => {
    render(<ClientsTable clients={clients} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "brasov" } });
    expect(names()).toEqual([expect.stringContaining("Cabinet Ana")]);
  });

  it("filters by status and sorts", () => {
    render(<ClientsTable clients={clients} />);
    expect(names()).toEqual([expect.stringContaining("Bogdan"), expect.stringContaining("Ana")]);
    choose("Sortare", /Nume/);
    expect(names()).toEqual([expect.stringContaining("Ana"), expect.stringContaining("Bogdan")]);
    choose("Status", /Date cabinet/);
    expect(names()).toEqual([expect.stringContaining("Bogdan")]);
  });
});
