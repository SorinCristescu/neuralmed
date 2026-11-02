// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/support/server/actions", () => ({
  createSupportTicket: vi.fn(),
  prepareSupportUploads: vi.fn(),
}));

import { NewTicketDialog } from "@/components/features/support/NewTicketDialog";

// Sesizare nouă: the required fields are marked, and Eroare is picked by default.

afterEach(cleanup);

function open() {
  render(
    <TooltipProvider>
      <NewTicketDialog />
    </TooltipProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Sesizare nouă/ }));
}

describe("NewTicketDialog", () => {
  it("starts with Eroare selected", () => {
    open();
    expect(screen.getByRole("radio", { name: "Eroare" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Întrebare" }).getAttribute("aria-checked")).toBe("false");
  });

  it("marks Tip, Subiect and Descriere as required, and Ecran as optional", () => {
    open();
    expect(screen.getByRole("radiogroup", { name: "Tip" }).getAttribute("aria-required")).toBe("true");
    expect(screen.getByLabelText(/Subiect/).getAttribute("aria-required")).toBe("true");
    expect(screen.getByLabelText(/Descriere/).getAttribute("aria-required")).toBe("true");
    expect(screen.getByLabelText(/Ecran/).getAttribute("aria-required")).toBeNull();
    // The visible marker: one asterisk per required field.
    expect(screen.getAllByText("*")).toHaveLength(3);
  });
});
