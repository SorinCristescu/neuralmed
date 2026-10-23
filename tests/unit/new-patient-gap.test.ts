import { describe, expect, it } from "vitest";

import { EMPTY_NEW_PATIENT, newPatientGap, type NewPatientValues } from "@/components/features/patients/NewPatientFields";

// What the «Pacient nou» form still needs, said the way the form is laid out:
// a minor needs an Aparținător (there is no «Fără telefon» for them), an adult
// a phone or «Fără telefon» (#37).

const values = (over: Partial<NewPatientValues>): NewPatientValues => ({ ...EMPTY_NEW_PATIENT, ...over });
const named = { firstName: "Andrei", familyName: "Toma" };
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

  it("has nothing to ask once the form is complete", () => {
    expect(newPatientGap(values({ ...named, phone: "0722123456" }))).toBeNull();
    expect(newPatientGap(values({ ...named, noPhone: true }))).toBeNull();
    expect(
      newPatientGap(values({ ...named, dateOfBirth: MINOR_DOB, guardianName: "Elena Toma", guardianRelation: "mamă", guardianPhone: "0722123456" })),
    ).toBeNull();
  });
});
