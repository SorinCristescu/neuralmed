// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PatientEmailPanel } from "@/components/features/patients/PatientEmailPanel";

// The email on the Fișa (#75): «Fără email» shows with its reason; a patient
// still to be asked shows «Lipsește emailul»; nothing once the email is there.

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/patients/server/email-actions", () => ({ setPatientEmail: vi.fn() }));
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

afterEach(cleanup);

describe("PatientEmailPanel", () => {
  it("shows «Fără email» with the reason", () => {
    render(<PatientEmailPanel patientId="p1" email={null} noEmailReason="Vârstnic, nu folosește email" />);
    expect(screen.getByRole("status").textContent).toContain("Fără email");
    expect(screen.getByRole("status").textContent).toContain("Vârstnic, nu folosește email");
    expect(screen.getByRole("button", { name: "Adaugă emailul" })).toBeTruthy();
  });

  it("asks for the email when there is none and no mark", () => {
    render(<PatientEmailPanel patientId="p1" email={null} noEmailReason={null} />);
    expect(screen.getByRole("status").textContent).toContain("Lipsește emailul");
    expect(screen.getByRole("button", { name: "Completează emailul" })).toBeTruthy();
  });

  it("after marking «Fără email», «Adaugă emailul» takes an address again", () => {
    const { rerender } = render(<PatientEmailPanel patientId="p1" email={null} noEmailReason={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Completează emailul" }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText("Motivul"), { target: { value: "Nu are email" } });
    expect((screen.getByLabelText("Email") as HTMLInputElement).disabled).toBe(true);

    // The save closes the dialog and router.refresh() brings the mark back.
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    rerender(<PatientEmailPanel patientId="p1" email={null} noEmailReason="Nu are email" />);
    fireEvent.click(screen.getByRole("button", { name: "Adaugă emailul" }));
    expect((screen.getByLabelText("Email") as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByLabelText("Motivul")).toBeNull();
  });

  it("shows nothing once the email is there", () => {
    const { container } = render(<PatientEmailPanel patientId="p1" email="ion@example.ro" noEmailReason={null} />);
    expect(container.textContent).toBe("");
  });
});
