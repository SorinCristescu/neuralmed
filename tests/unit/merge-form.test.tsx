// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/features/patients/server/merge-actions", () => ({ mergePatients: vi.fn() }));
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { MergeForm } from "@/components/features/patients/MergeForm";
import type { MergeRecord } from "@/features/patients/merge";

// The merge screen (spec #1, D16): both records side by side, a choice where
// they differ, and «Unește fișele» only once the whole name is typed.

afterEach(cleanup);

const record = (over: Partial<MergeRecord & { id: string }>): MergeRecord & { id: string } => ({
  id: "x",
  fullName: "",
  cnpValid: false,
  first_name: null,
  family_name: null,
  cnp: null,
  date_of_birth: null,
  sex: null,
  phone: null,
  email: null,
  citizenship: null,
  id_doc_type: null,
  id_doc_number: null,
  address_line: null,
  address_city: null,
  address_county: null,
  family_doctor: null,
  ...over,
});

const keep = record({ id: "k", fullName: "Ioana Pop", first_name: "Ioana", family_name: "Pop", phone: "+40723111222" });
const absorb = record({ id: "a", fullName: "Ioana Pop-Marin", first_name: "Ioana", family_name: "Pop-Marin", phone: "+40723111222" });

describe("MergeForm", () => {
  it("offers a choice only where both records differ", () => {
    render(<MergeForm keep={keep} absorb={absorb} />);
    expect(screen.getAllByRole("radio")).toHaveLength(2); // Nume: one per record
  });

  it("enables «Unește fișele» only once the whole name is typed", () => {
    render(<MergeForm keep={keep} absorb={absorb} />);
    const button = screen.getByRole("button", { name: "Unește fișele" });
    expect(button).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("Numele complet"), { target: { value: "ioana pop" } });
    expect(button).toHaveProperty("disabled", false);
  });

  it("says why two different valid CNPs cannot be joined, and keeps the button off", () => {
    render(
      <MergeForm
        keep={{ ...keep, cnp: "1961118234561", cnpValid: true }}
        absorb={{ ...absorb, cnp: "2900315123452", cnpValid: true }}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("CNP-uri valide diferite");
    fireEvent.change(screen.getByLabelText("Numele complet"), { target: { value: "Ioana Pop" } });
    expect(screen.getByRole("button", { name: "Unește fișele" })).toHaveProperty("disabled", true);
  });
});
