import { describe, expect, it } from "vitest";

import { newPatientSchema, personFrom } from "@/features/patients/newPatientSchema";

// The email is one of the Câmpuri minime (#75, spec #65): «Pacient nou» needs
// it at every entry, unless «Fără email» is ticked with a reason — the same
// shape as «Fără telefon».

const adult = { firstName: "Ion", familyName: "Pop", phone: "0723 111 222" };
const messages = (input: unknown) => {
  const r = newPatientSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("newPatientSchema: the email", () => {
  it("asks for the email, or «Fără email»", () => {
    expect(messages(adult)).toContain("Emailul este obligatoriu (sau bifați «Fără email»).");
    expect(messages({ ...adult, email: "" })).toContain("Emailul este obligatoriu (sau bifați «Fără email»).");
    expect(messages({ ...adult, email: "ion.pop@example.ro" })).toEqual([]);
  });

  it("refuses an address that is not an email", () => {
    expect(messages({ ...adult, email: "ion.pop" })).toContain("Adresă de email invalidă.");
  });

  it("«Fără email» needs the reason", () => {
    expect(messages({ ...adult, noEmail: true })).toContain("Scrieți de ce pacientul nu are email.");
    expect(messages({ ...adult, noEmail: true, noEmailReason: "  " })).toContain("Scrieți de ce pacientul nu are email.");
    expect(messages({ ...adult, noEmail: true, noEmailReason: "Vârstnic, nu folosește email" })).toEqual([]);
  });

  it("a minor needs it too: the email on the Fișă is the Aparținător's", () => {
    const child = {
      firstName: "Andrei",
      familyName: "Pop",
      dateOfBirth: "2016-04-02",
      guardian: { name: "Elena Pop", relation: "mamă", phone: "0723 111 222" },
    };
    expect(messages(child)).toContain("Emailul este obligatoriu (sau bifați «Fără email»).");
    expect(messages({ ...child, email: "elena.pop@example.ro" })).toEqual([]);
  });
});

describe("personFrom: the email", () => {
  it("records the email, with no «Fără email» mark", () => {
    const p = personFrom(newPatientSchema.parse({ ...adult, email: "ion.pop@example.ro" }));
    expect(p).toMatchObject({ email: "ion.pop@example.ro", noEmailReason: null });
  });

  it("«Fără email» records the reason and no email, even if one was typed before ticking", () => {
    const p = personFrom(
      newPatientSchema.parse({ ...adult, email: "ion.pop@example.ro", noEmail: true, noEmailReason: " Nu are email " }),
    );
    expect(p).toMatchObject({ email: null, noEmailReason: "Nu are email" });
  });
});
