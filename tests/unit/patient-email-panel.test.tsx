// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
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

  it("shows nothing once the email is there", () => {
    const { container } = render(<PatientEmailPanel patientId="p1" email="ion@example.ro" noEmailReason={null} />);
    expect(container.textContent).toBe("");
  });
});
