// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// «Șterge cabinetul» (0104): the dialog counts what goes, warns again for the
// signed record, and only deletes once the exact name is typed; the server
// re-checks the name and the role itself.

const actions = vi.hoisted(() => ({
  previewPracticeDeletion: vi.fn(),
  deletePractice: vi.fn(),
}));
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/features/platform/server/practiceDeletionActions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { DeletePracticeCard } from "@/components/features/platform/DeletePracticeCard";
import { confirmationMatches, summarizeFootprint } from "@/features/platform/practiceDeletionShape";

const ID = "0b6f8f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

describe("summarizeFootprint", () => {
  it("groups the tables the dialog names and sums the rest", () => {
    const { lines, clinicalRecords } = summarizeFootprint({
      "tier2.notes": 3,
      "tier2.note_amendments": 1,
      "tier2.prescriptions": 2,
      "tier2.prescription_line": 5,
      "tier1.appointments": 10,
      "tier1.visit_types": 4,
      "tier1.member_availability": 6,
    });
    expect(lines).toEqual([
      { label: "Programări", count: 10 },
      { label: "Note clinice", count: 4 },
      { label: "Rețete", count: 2 },
      { label: "Alte date (setări, programul, formulare…)", count: 15 },
    ]);
    expect(clinicalRecords).toBe(11);
  });
});

describe("confirmationMatches", () => {
  it("wants the exact name, spaces around it aside", () => {
    expect(confirmationMatches("  Cabinet Ana ", "Cabinet Ana")).toBe(true);
    expect(confirmationMatches("cabinet ana", "Cabinet Ana")).toBe(false);
    expect(confirmationMatches("Cabinet", "Cabinet Ana")).toBe(false);
    expect(confirmationMatches("", "")).toBe(false);
  });
});

describe("DeletePracticeCard", () => {
  beforeEach(() => {
    actions.previewPracticeDeletion.mockResolvedValue({
      ok: true,
      preview: {
        practiceId: ID,
        name: "Cabinet Ana",
        lines: [{ label: "Note clinice", count: 4 }],
        clinicalRecords: 4,
        files: 2,
        external: { clerk: true, stripe: true, twilio: false },
      },
    });
    actions.deletePractice.mockResolvedValue({ ok: true, name: "Cabinet Ana", steps: [{ step: "Baza de date", ok: true }] });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  async function openDialog() {
    render(<DeletePracticeCard practiceId={ID} name="Cabinet Ana" />);
    fireEvent.click(screen.getByRole("button", { name: "Șterge cabinetul" }));
    await screen.findByLabelText("Ce se șterge");
  }

  it("shows the counts and the signed-record warning", async () => {
    await openDialog();
    expect(screen.getByText("Note clinice")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/4.*dosarul medical/);
    expect(screen.getByText("Abonamentul Stripe se anulează.")).toBeTruthy();
  });

  it("🔴 stays locked until the exact name is typed, then deletes and leaves", async () => {
    await openDialog();
    const go = screen.getByRole("button", { name: "Șterge definitiv" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Tastați numele cabinetului/), { target: { value: "Cabinet" } });
    expect(go.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Tastați numele cabinetului/), { target: { value: "Cabinet Ana" } });
    expect(go.disabled).toBe(false);
    fireEvent.click(go);

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/platform/clients"));
    expect(actions.deletePractice).toHaveBeenCalledWith({ practiceId: ID, confirmName: "Cabinet Ana" });
  });
});
