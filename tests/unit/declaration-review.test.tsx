// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DeclarationReview } from "@/components/features/patients/DeclarationReview";
import type { PendingProposal } from "@/features/patients/server/declarations-review";

// A pending Propunere de modificare says what «Acceptă» does to it: an
// identity proposal writes the Fișă, a clinical one only records the
// decision (#36).

vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/patients/server/review-actions", () => ({
  reviewProposal: vi.fn(),
  confirmDeclaration: vi.fn(),
}));

afterEach(cleanup);

const proposal = (over: Partial<PendingProposal>): PendingProposal => ({
  id: "p1",
  patientId: "pat",
  target: "demographics",
  payload: {},
  submittedAt: "2026-10-20T10:00:00.000Z",
  diff: null,
  problems: [],
  ...over,
});

describe("DeclarationReview (#36)", () => {
  it("tells what «Acceptă» does, per kind of proposal", () => {
    render(
      <DeclarationReview
        declarations={[]}
        proposals={[
          proposal({ id: "identity", target: "demographics", payload: { source: "intake", address: "Str. Fabricii 3" } }),
          proposal({ id: "clinical", target: "history", payload: { category: "surgical", description: "Apendicectomie, 2014" } }),
        ]}
      />,
    );
    const [identity, clinical] = screen.getAllByRole("listitem");

    expect(within(identity).getByText(/trece datele în fișă/)).toBeTruthy();
    expect(within(identity).getByText(/Asigurarea se adaugă ca rând nou/)).toBeTruthy();

    expect(within(clinical).getByText(/înregistrează decizia dumneavoastră/)).toBeTruthy();
    expect(within(clinical).getByText(/adăugați-o în Fișa medicală/)).toBeTruthy();
    expect(within(clinical).queryByText(/trece datele în fișă/)).toBeNull();
    expect(within(clinical).queryByText(/Asigurarea/)).toBeNull();
  });
});
