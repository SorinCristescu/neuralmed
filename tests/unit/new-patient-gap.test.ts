import { describe, expect, it } from "vitest";

import {
  EMPTY_NEW_PATIENT,
  newPatientGap,
  newPatientInput,
  type NewPatientValues,
} from "@/components/features/patients/NewPatientFields";

// What the «Pacient nou» form still needs, said the way the form is laid out:
// a minor needs an Aparținător (there is no «Fără telefon» for them), an adult
// a phone or «Fără telefon» (#37). Everyone needs an email or «Fără email»
// with a reason (#75); a minor's is the Aparținător's own (#84).

const values = (over: Partial<NewPatientValues>): NewPatientValues => ({ ...EMPTY_NEW_PATIENT, ...over });
const named = { firstName: "Andrei", familyName: "Toma", email: "andrei.toma@example.ro" };
const MINOR_DOB = "2016-06-01";

describe("newPatientGap", () => {
  it("asks for the names first", () => {
    expect(newPatientGap(values({ firstName: "Andrei" }))).toBe("Completați prenumele și numele pacientului.");
  });

  it("asks a minor for the Aparținător, never for «Fără telefon»", () => {
    const gap = newPatientGap(values({ ...named, dateOfBirth: MINOR_DOB, guardianName: "Elena Toma", guardianRelation: "mamă" }));
    expect(gap).toBe("Pacientul este minor: completați aparținătorul (nume, relație, telefon).");
    expect(gap).not.toContain("Fără telefon");
  });

  it("asks an adult for a phone or «Fără telefon»", () => {
    expect(newPatientGap(values(named))).toBe("Completați telefonul pacientului sau bifați «Fără telefon».");
  });

  it("asks for the email or «Fără email», then for the reason", () => {
    const noEmail = { ...named, email: "", phone: "0722123456" };
    expect(newPatientGap(values(noEmail))).toBe("Completați emailul pacientului sau bifați «Fără email».");
    expect(newPatientGap(values({ ...noEmail, noEmail: true }))).toBe("Scrieți de ce pacientul nu are email.");
    expect(newPatientGap(values({ ...noEmail, noEmail: true, noEmailReason: "Nu are email" }))).toBeNull();
  });

  it("asks a minor for the email too, once the Aparținător is there", () => {
    const child = { ...named, email: "", dateOfBirth: MINOR_DOB, guardianName: "Elena Toma", guardianRelation: "mamă" as const, guardianPhone: "0722123456" };
    expect(newPatientGap(values(child))).toBe("Completați emailul aparținătorului sau bifați «Fără email».");
  });

  it("sends a minor's email as the Aparținător's own, not the child's (#84)", () => {
    const child = { ...named, dateOfBirth: MINOR_DOB, guardianName: "Elena Toma", guardianRelation: "mamă" as const, guardianPhone: "0722123456" };
    const input = newPatientInput(values(child));
    expect(input?.email).toBeNull();
    expect(input?.guardian).toEqual({ name: "Elena Toma", relation: "mamă", phone: "0722123456", email: "andrei.toma@example.ro" });
  });

  it("has nothing to ask once the form is complete", () => {
    expect(newPatientGap(values({ ...named, phone: "0722123456" }))).toBeNull();
    expect(newPatientGap(values({ ...named, noPhone: true }))).toBeNull();
    expect(
      newPatientGap(values({ ...named, dateOfBirth: MINOR_DOB, guardianName: "Elena Toma", guardianRelation: "mamă", guardianPhone: "0722123456" })),
    ).toBeNull();
  });
});
