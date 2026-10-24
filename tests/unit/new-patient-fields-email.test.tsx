// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_NEW_PATIENT,
  NewPatientFields,
  newPatientInput,
  type NewPatientValues,
} from "@/components/features/patients/NewPatientFields";

// The email in the common «Pacient nou» form (#75): one of the Câmpuri
// minime, with «Fără email» and its reason for the person who has none.

afterEach(cleanup);

const adult: NewPatientValues = { ...EMPTY_NEW_PATIENT, firstName: "Ion", familyName: "Pop", phone: "0723 111 222" };

describe("NewPatientFields: the email", () => {
  it("asks for the email among the Câmpuri minime, with «Fără email»", () => {
    render(<NewPatientFields value={adult} onChange={() => {}} />);
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.getByLabelText(/Fără email/)).toBeTruthy();
    expect(screen.queryByLabelText("Motivul")).toBeNull();
  });

  it("«Fără email» asks for the reason instead of the address", () => {
    const onChange = vi.fn();
    const { rerender } = render(<NewPatientFields value={adult} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText(/Fără email/));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ noEmail: true }));
    rerender(<NewPatientFields value={{ ...adult, noEmail: true }} onChange={onChange} />);
    expect((screen.getByLabelText("Email") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByLabelText("Motivul")).toBeTruthy();
  });
});

describe("newPatientInput: the email", () => {
  it("waits for the email or the reason", () => {
    expect(newPatientInput(adult)).toBeNull();
    expect(newPatientInput({ ...adult, noEmail: true })).toBeNull();
  });

  it("sends the email, or «Fără email» with its reason", () => {
    expect(newPatientInput({ ...adult, email: " ion.pop@example.ro " })).toMatchObject({
      email: "ion.pop@example.ro",
      noEmail: false,
      noEmailReason: null,
    });
    expect(newPatientInput({ ...adult, email: "ion@x.ro", noEmail: true, noEmailReason: " Nu are email " })).toMatchObject({
      email: null,
      noEmail: true,
      noEmailReason: "Nu are email",
    });
  });
});
