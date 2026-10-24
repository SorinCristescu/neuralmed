// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  EMPTY_NEW_PATIENT,
  NewPatientFields,
  newPatientInput,
} from "@/components/features/patients/NewPatientFields";

// The common «Pacient nou» form (spec #1, D10): a minor brings up the
// Aparținător; their phone is the child's.

afterEach(cleanup);

const child = { ...EMPTY_NEW_PATIENT, firstName: "Andrei", familyName: "Pop", dateOfBirth: "2016-04-02", email: "elena.pop@example.ro" };

describe("NewPatientFields for a minor", () => {
  it("asks for the Aparținător instead of the child's own phone", () => {
    render(<NewPatientFields value={child} onChange={() => {}} />);
    expect(screen.getByText(/Aparținător — pacientul este minor/)).toBeTruthy();
    expect(screen.getByLabelText("Numele aparținătorului")).toBeTruthy();
    expect(screen.getByLabelText("Relația")).toBeTruthy();
    expect(screen.queryByText(/Fără telefon/)).toBeNull();
  });

  it("an adult sees the usual phone", () => {
    render(<NewPatientFields value={{ ...child, dateOfBirth: "1980-01-01" }} onChange={() => {}} />);
    expect(screen.queryByText(/Aparținător/)).toBeNull();
    expect(screen.getByText(/Fără telefon/)).toBeTruthy();
  });
});

describe("newPatientInput for a minor", () => {
  it("waits for the whole Aparținător, then sends their phone as the child's", () => {
    expect(newPatientInput(child)).toBeNull();
    const ready = { ...child, guardianName: "Elena Pop", guardianRelation: "mamă" as const, guardianPhone: "0723 111 222" };
    expect(newPatientInput(ready)).toMatchObject({
      phone: "0723 111 222",
      guardian: { name: "Elena Pop", relation: "mamă", phone: "0723 111 222" },
    });
  });
});
