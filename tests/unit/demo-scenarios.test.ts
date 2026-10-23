import { describe, expect, it } from "vitest";

import { duplicateReason, isMinorOn } from "@/features/patients/match";
import { GUARDIAN_RELATIONS } from "@/features/patients/minor";
import { isValidCnp } from "@/lib/cnp";
import { toE164 } from "@/lib/phone";
import { buildBlueprint, patientPhones, type Blueprint } from "@/lib/demo/blueprint";
import { addDays, instantOf, minutesOf } from "@/lib/demo/blueprint/dates";
import { demoCnp } from "@/lib/demo/blueprint/identity";

// The scenarios of the new patient ↔ appointment schema (#19): the demo
// cabinet must hold each one, built by the same rules the app applies.

const WEDNESDAY_MORNING = new Date("2026-10-21T07:30:00Z"); // 10:30 Bucharest
/** Two weeks of mornings, middays and late evenings — weekends included. */
const TODAYS: Date[] = Array.from({ length: 14 }, (_, d) =>
  ["05:00", "10:15", "21:40"].map((t) => new Date(`${addDays("2026-11-02", d)}T${t}:00Z`)),
).flat();

const b = buildBlueprint(WEDNESDAY_MORNING);
const today = new Date(`${b.todayDate}T12:00:00Z`);

const scenario = (bp: Blueprint, key: string) => {
  const s = bp.scenarios.find((p) => p.key === key);
  if (!s) throw new Error(`no scenario patient ${key}`);
  return s;
};
const fullName = (bp: Blueprint, key: string) => {
  const p = bp.patients.find((x) => x.key === key) ?? scenario(bp, key);
  return `${p.firstName} ${p.familyName}`;
};
const dobOf = (bp: Blueprint, key: string) => {
  const p = bp.patients.find((x) => x.key === key) ?? scenario(bp, key);
  return p.dob === null ? null : addDays(bp.todayDate, p.dob);
};
const appointmentsOf = (bp: Blueprint, key: string) =>
  bp.appointments.filter((a) => (a.patient.kind === "agenda" ? `a${a.patient.index}` : a.patient.key) === key);

describe("demo scenarios (#19)", () => {
  it("gives every scenario patient a checksum-valid, unique CNP and a phone in E.164", () => {
    for (const slot of [0, 1, 17]) {
      const phones = patientPhones(b, slot);
      const cnps = [...b.patients, ...b.scenarios.filter((s) => s.hasCnp)].map((p) =>
        demoCnp({ dob: addDays(b.todayDate, p.dob!), sex: p.sex, cnas: p.cnas, slot }),
      );
      for (const cnp of cnps) expect(isValidCnp(cnp), cnp).toBe(true);
      expect(new Set(cnps).size).toBe(cnps.length);
      for (const [key, phone] of phones) {
        if (phone !== null) expect(toE164(phone), key).toBe(phone);
      }
    }
  });

  it("puts a mother and her two minor children on one phone, the mother as Aparținător", () => {
    const phones = patientPhones(b, 0);
    const family = ["s01", "s02", "f22"];
    expect(new Set(family.map((k) => phones.get(k))).size).toBe(1);
    for (const child of ["s02", "f22"]) {
      expect(isMinorOn(dobOf(b, child), today), child).toBe(true);
      const guardian = (b.patients.find((p) => p.key === child) ?? scenario(b, child)).guardian;
      expect(guardian?.name, child).toBe(fullName(b, "s01"));
      expect(GUARDIAN_RELATIONS).toContain(guardian?.relation);
    }
    expect(isMinorOn(dobOf(b, "s01"), today)).toBe(false);
    // A family on one phone is not a Posibil duplicat.
    for (const [x, y] of [["s01", "s02"], ["s01", "f22"], ["s02", "f22"]]) {
      expect(
        duplicateReason(
          { fullName: fullName(b, x), phone: phones.get(x)!, dateOfBirth: dobOf(b, x) },
          { fullName: fullName(b, y), phone: phones.get(y)!, dateOfBirth: dobOf(b, y) },
        ),
      ).toBeNull();
    }
    // Each one has an appointment of their own ahead.
    for (const k of family) {
      expect(appointmentsOf(b, k).some((a) => a.at.day >= 1 && a.status !== "cancelled"), k).toBe(true);
    }
  });

  it("books the family one after the other on the same morning, at any day and hour", () => {
    for (const t of [WEDNESDAY_MORNING, ...TODAYS]) {
      const bp = buildBlueprint(t);
      const visits = ["s01", "s02", "f22"].map((k) => bp.appointments.find((a) => a.ref === `scenario:${k}`));
      for (const v of visits) expect(v, t.toISOString()).toBeDefined();
      const [first, ...rest] = visits.map((v) => v!);
      let end = minutesOf(first.at.time) + first.durationMin;
      for (const v of rest) {
        expect(v.at.day, t.toISOString()).toBe(first.at.day);
        expect(minutesOf(v.at.time), t.toISOString()).toBe(end);
        end += v.durationMin;
      }
    }
  });

  it("has a patient with no phone and one with a foreign number", () => {
    for (const slot of [0, 3]) {
      const phones = patientPhones(b, slot);
      expect(phones.get("s03")).toBeNull();
      expect(scenario(b, "s03").guardian).toBeNull();
      const foreign = phones.get("s04")!;
      expect(foreign.startsWith("+40")).toBe(false);
      expect(toE164(foreign)).toBe(foreign);
    }
    expect(patientPhones(b, 0).get("s04")).not.toBe(patientPhones(b, 1).get("s04"));
  });

  it("holds an open Posibil duplicat and a rejected one, each as the app's rule would flag it", () => {
    const phones = patientPhones(b, 0);
    const open = b.duplicates.filter((d) => d.status === "open");
    const rejected = b.duplicates.filter((d) => d.status === "rejected");
    expect(open.map((d) => [fullName(b, d.a), fullName(b, d.b)])).toEqual([["Maria Popescu", "Popescu Maria"]]);
    expect(rejected).toHaveLength(1);
    const twins = rejected[0];
    expect(dobOf(b, twins.a)).toBe(dobOf(b, twins.b));
    expect(twins.resolvedBy).toBe("reception");
    for (const d of b.duplicates) {
      expect(
        duplicateReason(
          { fullName: fullName(b, d.a), phone: phones.get(d.a)!, dateOfBirth: dobOf(b, d.a) },
          { fullName: fullName(b, d.b), phone: phones.get(d.b)!, dateOfBirth: dobOf(b, d.b) },
        ),
        `${d.a}/${d.b}`,
      ).toBe(d.reason);
    }
    // The record booked by phone has no CNP and no birth date yet.
    expect(scenario(b, open[0].b).hasCnp).toBe(false);
    expect(dobOf(b, open[0].b)).toBeNull();
  });

  it("books one «direct» appointment today, by now and on a free slot, at any day and hour", () => {
    for (const t of [WEDNESDAY_MORNING, ...TODAYS]) {
      const bp = buildBlueprint(t);
      const direct = bp.appointments.filter((a) => a.channel === "direct");
      expect(direct, t.toISOString()).toHaveLength(1);
      const [d] = direct;
      expect(d.at.day).toBe(0);
      expect(d.status).toBe("confirmed");
      expect(d.patient).toEqual({ kind: "scenario", key: "s09" });
      // Arrived: it starts by now whenever the working day has begun.
      if (bp.nowMinute >= minutesOf("08:00")) expect(minutesOf(d.at.time)).toBeLessThanOrEqual(bp.nowMinute);
      const start = instantOf(bp.todayDate, d.at).getTime();
      const end = start + d.durationMin * 60_000;
      for (const o of bp.appointments) {
        if (o === d || o.physician !== d.physician || o.at.day !== 0 || o.status === "cancelled") continue;
        const os = instantOf(bp.todayDate, o.at).getTime();
        const oe = os + o.durationMin * 60_000;
        expect(end <= os || start >= oe, `${t.toISOString()} ${o.ref}`).toBe(true);
      }
    }
  });

  it("leaves proposals pending: identity, clinical, and a new number from the Recepția AI", () => {
    const targets = b.proposals.map((p) => p.target);
    expect(targets).toContain("demographics");
    expect(targets.filter((t) => t !== "demographics").length).toBeGreaterThanOrEqual(1);
    const ai = b.proposals.filter((p) => p.payload.source === "reception_ai");
    expect(ai).toHaveLength(1);
    expect(ai[0].target).toBe("demographics");
    expect(ai[0].newPhone).toBe(true);
    for (const p of b.proposals) {
      expect(b.patients.some((x) => x.key === p.patientKey) || b.scenarios.some((x) => x.key === p.patientKey)).toBe(true);
    }
  });
});
