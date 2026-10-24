import { describe, expect, it } from "vitest";

import { newPatientSchema, personFrom } from "@/features/patients/newPatientSchema";

// Minori și Aparținător (spec #1, D10): a minor — by CNP or birth date — is
// registered with an Aparținător, whose phone is the child's by default.

const child = { firstName: "Andrei", familyName: "Pop", dateOfBirth: "2016-04-02", email: "elena.pop@example.ro" };
const guardian = { name: "Elena Pop", relation: "mamă", phone: "0723 111 222" };

describe("newPatientSchema for a minor", () => {
  it("asks for the Aparținător (name, relation, phone)", () => {
    const missing = newPatientSchema.safeParse({ ...child, phone: "0723 111 222" });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues.map((i) => i.message)).toContain(
        "Pacientul este minor: completați aparținătorul (nume, relație, telefon).",
      );
    }
    expect(newPatientSchema.safeParse({ ...child, guardian }).success).toBe(true);
  });

  it("knows a minor by the CNP too", () => {
    // CNP 5160402… : born 2 April 2016.
    expect(newPatientSchema.safeParse({ firstName: "Ana", familyName: "Pop", cnp: "5160402123456", phone: "0723 111 222" }).success).toBe(
      false,
    );
  });

  it("the child's phone is the Aparținător's", () => {
    const parsed = newPatientSchema.parse({ ...child, guardian });
    expect(personFrom(parsed)).toMatchObject({
      phone: "0723 111 222",
      guardian: { name: "Elena Pop", relation: "mamă", phone: "0723 111 222" },
    });
  });

  it("an adult needs no Aparținător", () => {
    const adult = newPatientSchema.parse({ firstName: "Ion", familyName: "Pop", dateOfBirth: "1980-01-01", phone: "0723 111 222", email: "ion.pop@example.ro" });
    expect(personFrom(adult).guardian).toBeNull();
  });

  it("accepts only mamă, tată or tutore as the relation", () => {
    expect(newPatientSchema.safeParse({ ...child, guardian: { ...guardian, relation: "vecină" } }).success).toBe(false);
  });
});
