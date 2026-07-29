import { describe, expect, it } from "vitest";

import { sanitizeClinicalContext } from "../../src/features/assistant/server/tools.read";
import type { ClinicalContext } from "../../src/features/assistant/server/clinicalContext";

// The identity-data rule (2026-07-29): the assistant never discloses a
// patient's contact/identity data, enforced by stripping it BEFORE the model
// sees any tool result. These tests pin the boundary — if a future field
// reintroduces phone or DOB into the model-facing view, this fails.

const base: ClinicalContext = {
  source: "authorizedPhysicianContext",
  patient: {
    id: "p-1",
    fullName: "Ana Popescu",
    phone: "+40712345678",
    dateOfBirth: "1980-03-15",
  },
  visits: [
    {
      visitId: "v-1",
      date: "2026-07-01T10:00:00.000Z",
      status: "confirmed",
      noteFields: { diagnostic: "HTA" },
      summary: "Control de rutină.",
    },
  ],
  prescriptions: [
    {
      date: "2026-07-01T10:30:00.000Z",
      lines: [{ drug: "Nebilet", dose: "5mg", frequency: "1/zi", duration: "30 zile" }],
    },
  ],
};

describe("sanitizeClinicalContext", () => {
  it("removes phone and birth date from the model-facing view", () => {
    const out = sanitizeClinicalContext(base);
    expect(JSON.stringify(out)).not.toContain("+40712345678");
    expect(JSON.stringify(out)).not.toContain("1980-03-15");
    expect("phone" in out.patient).toBe(false);
    expect("dateOfBirth" in out.patient).toBe(false);
  });

  it("keeps the clinically useful parts intact, adding a local date", () => {
    const out = sanitizeClinicalContext(base);
    expect(out.patient.fullName).toBe("Ana Popescu");
    expect(out.source).toBe("authorizedPhysicianContext");
    // Visits survive unchanged plus a pre-formatted Bucharest date — the
    // model reads `local` instead of doing UTC arithmetic itself.
    expect(out.visits).toEqual(
      base.visits.map((v) => ({ ...v, local: "1 iulie 2026" })),
    );
    expect(out.prescriptions).toEqual(base.prescriptions);
  });

  it("collapses DOB to age in years", () => {
    const out = sanitizeClinicalContext(base);
    // Born 1980-03-15; today is 2026 — exact value depends on the clock, but
    // it must be a plausible adult age, not a date.
    expect(out.patient.ageYears).toBeGreaterThanOrEqual(46);
    expect(out.patient.ageYears).toBeLessThanOrEqual(47);
  });

  it("handles a missing or junk birth date without throwing", () => {
    expect(
      sanitizeClinicalContext({
        ...base,
        patient: { ...base.patient, dateOfBirth: null },
      }).patient.ageYears,
    ).toBeNull();
    expect(
      sanitizeClinicalContext({
        ...base,
        patient: { ...base.patient, dateOfBirth: "not-a-date" },
      }).patient.ageYears,
    ).toBeNull();
  });
});
