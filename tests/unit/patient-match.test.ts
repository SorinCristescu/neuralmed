import { describe, expect, it } from "vitest";

import { isMinorOn, pickPatientRecord, sameFullName, samePerson } from "@/features/schedule/patientMatch";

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

describe("pickPatientRecord", () => {
  const rows = [
    { id: "mother", full_name: "Elena Pop", date_of_birth: "1985-02-01" },
    { id: "child", full_name: "Maria Pop", date_of_birth: "2016-05-10" },
  ];

  it("finds the named person among records sharing the phone", () => {
    expect(pickPatientRecord(rows, "Maria Pop")).toBe("child");
    expect(pickPatientRecord(rows, "Elena Pop")).toBe("mother");
  });

  it("returns null for someone new on the number", () => {
    expect(pickPatientRecord(rows, "Andrei Pop")).toBeNull();
  });

  it("tells same-named people apart by a known birth date", () => {
    const sameName = [{ id: "father", full_name: "Ion Pop", date_of_birth: "1970-01-01" }];
    expect(pickPatientRecord(sameName, "Ion Pop", "2014-03-03")).toBeNull();
    expect(pickPatientRecord(sameName, "Ion Pop", "1970-01-01")).toBe("father");
    expect(pickPatientRecord([{ id: "x", full_name: "Ion Pop", date_of_birth: null }], "Ion Pop", "2014-03-03")).toBe("x");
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
