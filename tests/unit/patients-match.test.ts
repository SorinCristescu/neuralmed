import { describe, expect, it } from "vitest";

import { callerOnNumber, chooseAccountRecord, decideMatch, duplicateReason, isMinorOn, sameFullName, samePerson } from "@/features/patients/match";

describe("samePerson", () => {
  it("matches the same name despite case, diacritics, order and small STT slips", () => {
    expect(samePerson("Ion Popescu", "ion popescu")).toBe(true);
    expect(samePerson("Ștefan Răduț", "Stefan Radut")).toBe(true);
    expect(samePerson("Ion Popescu", "Popescu Ion")).toBe(true);
    expect(samePerson("Ion Popescu", "Ion Popesco")).toBe(true);
    expect(samePerson("Ion", "Ion Popescu")).toBe(true);
  });

  it("keeps family members apart", () => {
    expect(samePerson("Elena Pop", "Maria Pop")).toBe(false);
    expect(samePerson("Maria Pop", "Mara Pop")).toBe(false);
    expect(samePerson("Ion Popescu", "Ana Popescu")).toBe(false);
    expect(samePerson("", "Ana")).toBe(false);
  });
});

describe("samePerson (spec #1: the one name comparison)", () => {
  it("ignores order, diacritics and a one-letter slip in a long name", () => {
    expect(samePerson("Maria Popescu", "Popescu Maria")).toBe(true);
    expect(samePerson("Ștefan Ionescu", "Stefan Ionescu")).toBe(true);
    expect(samePerson("Ion Popescu", "Ion Popesu")).toBe(true);
  });

});

describe("sameFullName (identity checks: linking a caller to a record)", () => {
  it("needs every word of the stored name, in any order, without typos", () => {
    expect(sameFullName("Ion Popescu", "Popescu Ion")).toBe(true);
    expect(sameFullName("Ștefan Răduț", "Stefan Radut Mihai")).toBe(true);
    expect(sameFullName("Ion Popescu", "Ion")).toBe(false);
    expect(sameFullName("Ion Popescu", "Ion Popesu")).toBe(false);
    expect(sameFullName("Ion", "Ion Popescu")).toBe(false);
    expect(sameFullName("Ion", "ion")).toBe(true);
  });
});

describe("isMinorOn", () => {
  it("is true until the 18th birthday", () => {
    const now = new Date("2026-10-21T12:00:00Z");
    expect(isMinorOn("2010-10-22", now)).toBe(true);
    expect(isMinorOn("2008-10-20", now)).toBe(false);
    expect(isMinorOn(null, now)).toBe(false);
  });
});

// Potrivirea pacientului (spec #1, D2): the CNP decides; otherwise phone AND
// name; the phone alone never decides.
describe("decideMatch", () => {
  const mother = { id: "mother", full_name: "Elena Pop", cnp: null, date_of_birth: "1985-02-01", onPhone: true };
  const child = { id: "child", full_name: "Maria Pop", cnp: null, date_of_birth: "2016-05-10", onPhone: true };

  it("finds the named person on a shared phone", () => {
    expect(decideMatch([mother, child], { fullName: "Maria Pop" })).toEqual({ kind: "sure", id: "child" });
  });

  it("names in another order and without diacritics still match", () => {
    const row = { id: "s", full_name: "Ștefan Ionescu", cnp: null, date_of_birth: null, onPhone: true };
    expect(decideMatch([row], { fullName: "Ionescu Stefan" })).toEqual({ kind: "sure", id: "s" });
  });

  it("asks when the phone belongs to someone else", () => {
    expect(decideMatch([mother], { fullName: "Andrei Pop" })).toEqual({
      kind: "candidates",
      reason: "same-phone",
      ids: ["mother"],
    });
  });

  it("asks when two records on the phone carry the name", () => {
    const twin = { ...child, id: "child-2", date_of_birth: null };
    expect(decideMatch([child, twin], { fullName: "Maria Pop" })).toEqual({
      kind: "candidates",
      reason: "ambiguous",
      ids: ["child", "child-2"],
    });
  });

  it("lets the CNP decide, even on another phone", () => {
    const byCnp = { id: "c", full_name: "Ion Rus", cnp: "1850101410012", date_of_birth: null, onPhone: false };
    expect(decideMatch([mother, byCnp], { fullName: "Ion Rus", cnp: "1850101410012" })).toEqual({ kind: "sure", id: "c" });
  });

  it("never takes a record whose CNP or birth date differs", () => {
    const other = { id: "o", full_name: "Ion Rus", cnp: "1850101410012", date_of_birth: null, onPhone: true };
    expect(decideMatch([other], { fullName: "Ion Rus", cnp: "5010101410019" }).kind).toBe("candidates");
    expect(decideMatch([mother], { fullName: "Elena Pop", dateOfBirth: "1990-01-01" }).kind).toBe("candidates");
  });

  it("the very same name wins over a near one, so the AI never piles up records", () => {
    const near = { id: "near", full_name: "Ion Popa", cnp: null, date_of_birth: null, onPhone: true };
    const same = { id: "same", full_name: "Ion Pop", cnp: null, date_of_birth: null, onPhone: true };
    expect(decideMatch([near, same], { fullName: "Pop Ion" })).toEqual({ kind: "sure", id: "same" });
  });

  it("a lone first name is a candidate, never a sure match", () => {
    const stub = { id: "stub", full_name: "Ion", cnp: null, date_of_birth: null, onPhone: true };
    expect(decideMatch([stub], { fullName: "Ion Ionescu" }).kind).toBe("candidates");
    expect(decideMatch([stub], { fullName: "Ion" })).toEqual({ kind: "sure", id: "stub" });
  });

  it("tolerates a slip in a full name", () => {
    const row = { id: "p", full_name: "Ion Popescu", cnp: null, date_of_birth: null, onPhone: true };
    expect(decideMatch([row], { fullName: "Ion Popesu" })).toEqual({ kind: "sure", id: "p" });
  });

  it("is none when nobody is on the phone or has the CNP", () => {
    expect(decideMatch([], { fullName: "Ana Noua" })).toEqual({ kind: "none" });
  });
});

describe("duplicateReason (spec #1, D14: when the system flags a Posibil duplicat)", () => {
  const ion = { fullName: "Ion Popescu", phone: "+40722111222", dateOfBirth: "1980-04-02" };

  it("the same phone with a similar name", () => {
    expect(duplicateReason(ion, { fullName: "Popesco Ion", phone: "0722 111 222", dateOfBirth: null })).toBe("same-phone");
    expect(duplicateReason(ion, { fullName: "Ion", phone: "+40722111222", dateOfBirth: "1950-01-01" })).toBe("same-phone");
  });

  it("the identical name with the same birth date, whatever the phone", () => {
    expect(duplicateReason(ion, { fullName: "Popescu Ion", phone: "+40733000000", dateOfBirth: "1980-04-02" })).toBe(
      "same-name-dob",
    );
    expect(duplicateReason(ion, { fullName: "Ion Popescu", phone: null, dateOfBirth: "1980-04-02" })).toBe("same-name-dob");
  });

  it("leaves a family on one phone and namesakes born on other days alone", () => {
    // Twins: one phone, one birth date, two names.
    expect(
      duplicateReason(
        { fullName: "Andrei Pop", phone: "+40722111222", dateOfBirth: "2015-06-01" },
        { fullName: "Andreea Pop", phone: "+40722111222", dateOfBirth: "2015-06-01" },
      ),
    ).toBeNull();
    expect(duplicateReason(ion, { fullName: "Ana Popescu", phone: "+40722111222", dateOfBirth: null })).toBeNull();
    expect(duplicateReason(ion, { fullName: "Ion Popescu", phone: "+40733000000", dateOfBirth: "1981-04-02" })).toBeNull();
    expect(duplicateReason(ion, { fullName: "Ion Popescu", phone: "+40733000000", dateOfBirth: null })).toBeNull();
    // A near name is not the identical name.
    expect(duplicateReason(ion, { fullName: "Ion Popesu", phone: null, dateOfBirth: "1980-04-02" })).toBeNull();
  });

  it("two patients without a phone are not «the same phone»", () => {
    expect(
      duplicateReason({ ...ion, phone: null, dateOfBirth: null }, { fullName: "Ion Popescu", phone: null, dateOfBirth: null }),
    ).toBeNull();
  });
});

describe("chooseAccountRecord (spec #1, D13: Legarea contului din portal)", () => {
  // Unlinked records a verified phone or email reaches, oldest first.
  const mother = { id: "m", fullName: "Elena Pop", dateOfBirth: "1980-03-02", practiceId: "A" };
  const child = { id: "c", fullName: "Maria Pop", dateOfBirth: "2014-09-10", practiceId: "A" };

  it("links the one record on the contact without asking", () => {
    expect(chooseAccountRecord([mother])).toEqual({ kind: "bind", id: "m" });
  });

  it("the same person at two cabinets: the oldest record, as before (portability links the rest)", () => {
    expect(chooseAccountRecord([mother, { ...mother, id: "m2", practiceId: "B" }])).toEqual({ kind: "bind", id: "m" });
  });

  it("asks for the name and birth date when a family shares the contact", () => {
    expect(chooseAccountRecord([mother, child])).toEqual({ kind: "ask" });
    // Even when each is a patient of another cabinet (pediatrician, family doctor).
    expect(chooseAccountRecord([{ ...child, practiceId: "B" }, mother])).toEqual({ kind: "ask" });
  });

  it("links only the record the name and birth date fit", () => {
    expect(chooseAccountRecord([mother, child], { fullName: "Pop Elena", dateOfBirth: "1980-03-02" })).toEqual({
      kind: "bind",
      id: "m",
    });
    expect(chooseAccountRecord([mother, child], { fullName: "maria pop", dateOfBirth: "2014-09-10" })).toEqual({
      kind: "bind",
      id: "c",
    });
    // Her oldest record; her record at the other cabinet waits for the CNP (portability).
    expect(
      chooseAccountRecord([child, { ...mother, practiceId: "B" }, { ...mother, id: "m2" }], {
        fullName: "Elena Pop",
        dateOfBirth: "1980-03-02",
      }),
    ).toEqual({ kind: "bind", id: "m" });
  });

  it("links nothing when nothing fits, or when two records of one cabinet fit", () => {
    expect(chooseAccountRecord([mother, child], { fullName: "Elena Pop", dateOfBirth: "1981-03-02" })).toEqual({
      kind: "none",
    });
    expect(chooseAccountRecord([mother, child], { fullName: "Elena", dateOfBirth: "1980-03-02" })).toEqual({
      kind: "none",
    });
    const twin = { ...mother, id: "m3" };
    expect(chooseAccountRecord([mother, twin, child], { fullName: "Elena Pop", dateOfBirth: "1980-03-02" })).toEqual({
      kind: "none",
    });
    // A record without a birth date cannot be confirmed: a name alone never links.
    expect(
      chooseAccountRecord([{ ...mother, dateOfBirth: null }, child], { fullName: "Elena Pop", dateOfBirth: "1980-03-02" }),
    ).toEqual({ kind: "none" });
    expect(chooseAccountRecord([])).toEqual({ kind: "none" });
  });
});

describe("callerOnNumber (spec #1, D8: who the reception AI may assume is calling)", () => {
  const now = new Date("2026-10-23T12:00:00Z");
  const elena = { name: "Elena Pop", dateOfBirth: "1980-03-02", hasGuardian: false };
  const maria = { name: "Maria Pop", dateOfBirth: "2014-09-10", hasGuardian: false };
  const ion = { name: "Ion Pop", dateOfBirth: null, hasGuardian: false };

  it("the one adult on the number", () => {
    expect(callerOnNumber([maria, elena], now)).toEqual({ caller: elena, others: [maria] });
  });

  it("nobody when several adults share it — never the oldest", () => {
    expect(callerOnNumber([elena, ion, maria], now)).toEqual({ caller: null, others: [elena, ion, maria] });
  });

  it("nobody when only a child, or a ward with a guardian, is on it", () => {
    expect(callerOnNumber([maria], now)).toEqual({ caller: null, others: [maria] });
    expect(callerOnNumber([{ ...ion, hasGuardian: true }], now)).toEqual({
      caller: null,
      others: [{ ...ion, hasGuardian: true }],
    });
  });
});
