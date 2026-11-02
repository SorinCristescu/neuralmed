import { afterEach, describe, expect, it, vi } from "vitest";

import {
  canOfferTeleconsults,
  eligibilityLabel,
  physicianEligibility,
  requiresPriorVisit,
  telemedicineEnabled,
  type TeleconsultRule,
} from "@/features/telemedicine/eligibility";

// Telemedicina (#250): who may offer Teleconsultații. A doctor qualifies by
// a specialty from HG 1133/2022 that the Platform keeps allowed; they offer
// them once the cabinet has turned telemedicine on, the admin has picked
// them and they passed the test call.

const RULES: TeleconsultRule[] = [
  { specialtyCode: "cardiologie", enabled: true, inPersonFirst: false },
  { specialtyCode: "dermatovenerologie", enabled: true, inPersonFirst: true },
  { specialtyCode: "psihiatrie", enabled: false, inPersonFirst: false },
];

const doctor = {
  role: "physician",
  status: "active",
  specialty: "cardiologie",
  teleconsultEnabled: true,
  teleconsultTestPassedAt: new Date("2026-11-01T10:00:00Z"),
};

describe("physicianEligibility", () => {
  it("accepts a physician whose specialty is listed and allowed", () => {
    expect(physicianEligibility(doctor, RULES)).toEqual({ ok: true });
  });

  it("refuses those who are not physicians", () => {
    expect(physicianEligibility({ ...doctor, role: "assistant" }, RULES)).toEqual({ ok: false, reason: "not_physician" });
  });

  it("refuses a suspended physician", () => {
    expect(physicianEligibility({ ...doctor, status: "suspended" }, RULES)).toEqual({ ok: false, reason: "suspended" });
  });

  it("refuses a physician without a specialty", () => {
    expect(physicianEligibility({ ...doctor, specialty: null }, RULES)).toEqual({ ok: false, reason: "no_specialty" });
  });

  it("refuses a specialty missing from HG 1133", () => {
    expect(physicianEligibility({ ...doctor, specialty: "medicina_estetica" }, RULES)).toEqual({
      ok: false,
      reason: "specialty_not_listed",
    });
  });

  it("refuses a listed specialty the Platform has turned off", () => {
    expect(physicianEligibility({ ...doctor, specialty: "psihiatrie" }, RULES)).toEqual({
      ok: false,
      reason: "specialty_disabled",
    });
  });
});

describe("canOfferTeleconsults", () => {
  const on = { telemedicineEnabled: true };

  it("is true for an eligible, picked doctor who passed the test call, in a cabinet that turned it on", () => {
    expect(canOfferTeleconsults(on, doctor, RULES)).toBe(true);
  });

  it("is false while the cabinet has not turned telemedicine on", () => {
    expect(canOfferTeleconsults({ telemedicineEnabled: false }, doctor, RULES)).toBe(false);
  });

  it("is false until the admin picks the doctor", () => {
    expect(canOfferTeleconsults(on, { ...doctor, teleconsultEnabled: false }, RULES)).toBe(false);
  });

  it("is false until the test call passed", () => {
    expect(canOfferTeleconsults(on, { ...doctor, teleconsultTestPassedAt: null }, RULES)).toBe(false);
  });

  it("is false when the specialty stops being allowed", () => {
    expect(canOfferTeleconsults(on, { ...doctor, specialty: "psihiatrie" }, RULES)).toBe(false);
  });
});

describe("requiresPriorVisit", () => {
  it("follows the Platform's «first consultation in the cabinet» switch", () => {
    expect(requiresPriorVisit("dermatovenerologie", RULES)).toBe(true);
    expect(requiresPriorVisit("cardiologie", RULES)).toBe(false);
    expect(requiresPriorVisit(null, RULES)).toBe(false);
  });
});

describe("eligibilityLabel", () => {
  it("explains in Romanian why a doctor cannot offer Teleconsultații", () => {
    expect(eligibilityLabel("specialty_not_listed", "Medicină estetică")).toBe(
      "Medicină estetică nu este în lista HG 1133/2022.",
    );
    expect(eligibilityLabel("specialty_disabled", "Psihiatrie")).toBe(
      "Psihiatrie este oprită temporar pentru Teleconsultații.",
    );
    expect(eligibilityLabel("no_specialty")).toBe("Medicul nu are o specialitate setată.");
    expect(eligibilityLabel("not_physician")).toBe("Doar medicii pot oferi Teleconsultații.");
    expect(eligibilityLabel("suspended")).toBe("Contul medicului este suspendat.");
  });
});

describe("telemedicineEnabled", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is on in the demo", () => {
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("TELEMEDICINE_ENABLED", "");
    expect(telemedicineEnabled()).toBe(true);
  });

  it("is off in production unless TELEMEDICINE_ENABLED=1", () => {
    vi.stubEnv("DEMO_MODE", "");
    vi.stubEnv("TELEMEDICINE_ENABLED", "");
    expect(telemedicineEnabled()).toBe(false);
    vi.stubEnv("TELEMEDICINE_ENABLED", "1");
    expect(telemedicineEnabled()).toBe(true);
  });
});
