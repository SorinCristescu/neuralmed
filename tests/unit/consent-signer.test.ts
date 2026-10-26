import { describe, expect, it } from "vitest";

import { consentSignerFor, guardianDeclaration } from "@/features/patients/consentSigner";

// Who signs a consent (#46): the patient, or — for a minor or a patient with
// an Aparținător — the Aparținător, in the patient's name, after a declaration.

const NOW = new Date("2026-10-23T12:00:00Z");

describe("consentSignerFor", () => {
  it("an adult signs for themselves", () => {
    expect(
      consentSignerFor({ firstName: "Ioana", fullName: "Ioana Pop", dateOfBirth: "1990-01-01", guardian: null }, NOW),
    ).toEqual({ signedBy: "patient" });
  });

  it("a minor's Aparținător signs, named with their relation", () => {
    expect(
      consentSignerFor(
        {
          firstName: "Tudor",
          fullName: "Tudor Zaharia",
          dateOfBirth: "2019-09-17",
          guardian: { name: "Raluca Zaharia", relation: "mamă" },
        },
        NOW,
      ),
    ).toEqual({ signedBy: "guardian", name: "Raluca Zaharia", relation: "mamă", patientName: "Tudor Zaharia", minor: true });
  });
});

describe("guardianDeclaration", () => {
  it("is the approved sentence, with the relation and the child's full name", () => {
    expect(
      guardianDeclaration({ signedBy: "guardian", name: "Raluca Zaharia", relation: "mamă", patientName: "Tudor Zaharia", minor: true }),
    ).toBe(
      "Ca aparținător (mamă), semnez acest consimțământ în numele pacientului minor Tudor Zaharia. Declarațiile de mai jos îl privesc pe pacient.",
    );
  });

  it("leaves out the relation when the record has none", () => {
    expect(
      guardianDeclaration({ signedBy: "guardian", name: null, relation: null, patientName: "Tudor Zaharia", minor: true }),
    ).toBe(
      "Ca aparținător, semnez acest consimțământ în numele pacientului minor Tudor Zaharia. Declarațiile de mai jos îl privesc pe pacient.",
    );
  });

  it("speaks of the patient, not a minor, for an adult with an Aparținător", () => {
    expect(
      guardianDeclaration({ signedBy: "guardian", name: "Ion Pop", relation: "tutore", patientName: "Maria Pop", minor: false }),
    ).toBe("Ca aparținător (tutore), semnez acest consimțământ în numele pacientului Maria Pop. Declarațiile de mai jos îl privesc pe pacient.");
  });

  it("is absent when the patient signs", () => {
    expect(guardianDeclaration({ signedBy: "patient" })).toBeNull();
  });
});
