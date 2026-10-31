import { describe, expect, it } from "vitest";

import { buildBlueprint, visitRef } from "@/lib/demo/blueprint";
import { dateOf, instantOf } from "@/lib/demo/blueprint/dates";
import {
  clinicalRows,
  documentedIdentityRows,
  emptyClinicalRows,
  emptyIdentityRows,
  type RecordContext,
} from "@/lib/demo/builders/record";

// The pure row builders the demo seeder bulk-inserts (src/lib/demo/seed.ts),
// run for every documented patient of the blueprint without a database. A
// throw here is a demo cabinet that never finishes preparing.

const TODAY = new Date("2026-10-21T07:30:00Z");

function context(todayDate: string): RecordContext {
  let n = 0;
  return {
    practiceId: "practice",
    physicianId: { owner: "owner-id", doctor: "doctor-id" },
    parafa: { owner: "D10001", doctor: "D10002" },
    instant: (at) => instantOf(todayDate, at).toISOString(),
    date: (day) => dateOf(todayDate, day),
    newId: () => `id-${++n}`,
    icdLabel: (code) => code,
    hasSpecialty: () => true,
    filePrefix: "demo-blueprint/v3",
    noteTemplateVersionId: { owner: "tpl-owner", doctor: "tpl-doctor" },
  };
}

describe("demo record builders", () => {
  const bp = buildBlueprint(TODAY);
  const ctx = context(bp.todayDate);
  const appointments = new Map(
    bp.appointments.map((a) => {
      const startsAt = instantOf(bp.todayDate, a.at);
      return [a.ref, { id: a.ref, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + a.durationMin * 60_000).toISOString() }];
    }),
  );

  it("builds identity and clinical rows for every documented patient", () => {
    for (const p of bp.patients) {
      const identity = emptyIdentityRows();
      const clinical = emptyClinicalRows();
      expect(() => {
        documentedIdentityRows(ctx, p, `patient-${p.key}`, { cnp: "1", phone: "+40700000010", email: "x@example.com" }, identity);
        clinicalRows({ ctx, patient: p, patientId: `patient-${p.key}`, appointment: (i) => appointments.get(visitRef(p.key, i))!, out: clinical });
      }, p.key).not.toThrow();
      expect(clinical.visits, p.key).toHaveLength(p.visits.length);
    }
  });

  it("registers a first-time patient before today, not seen yet", () => {
    const first = bp.patients.filter((p) => p.visits.length === 0);
    expect(first.map((p) => p.key)).toEqual(["c24", "c27"]);
    for (const p of first) {
      const identity = emptyIdentityRows();
      documentedIdentityRows(ctx, p, "patient", { cnp: "1", phone: "+40700000010", email: "x@example.com" }, identity);
      const link = identity.practicePatient[0];
      expect(link.last_seen_at).toBeNull();
      expect(String(link.first_seen_at) < ctx.instant({ day: 0, time: "00:00" })).toBe(true);
      // Registered before the referral and the labs it came with.
      const earliest = Math.min(...p.issued.map((d) => d.at.day), ...p.labs.map((l) => l.collected));
      expect(String(link.first_seen_at) < ctx.instant({ day: earliest, time: "00:00" })).toBe(true);
    }
  });
});
