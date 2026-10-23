import { describe, expect, it } from "vitest";

import { decideMatch, isMinorOn, sameFullName, samePerson } from "@/features/patients/match";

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
