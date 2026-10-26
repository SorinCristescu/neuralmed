import { describe, expect, it } from "vitest";

import { patientIdFromPath, withScreenPatient } from "@/features/assistant/screenPatient";

// Ticket #97 (spec #67, 3.2): on a patient's record, "acest pacient" is the
// patient on the screen. The id comes from the page's route on the server,
// and a patient tool called without a patient gets it.

const ID = "0ba1a05e-ba62-4b20-90ad-354ca4efa46f";

describe("patientIdFromPath", () => {
  it("reads the id from a patient's record, with or without a tab", () => {
    expect(patientIdFromPath(`/patients/${ID}`)).toBe(ID);
    expect(patientIdFromPath(`/patients/${ID}?tab=analize`)).toBe(ID);
    expect(patientIdFromPath(`/patients/${ID}/`)).toBe(ID);
  });

  it("finds nothing elsewhere", () => {
    expect(patientIdFromPath("/patients")).toBeNull();
    expect(patientIdFromPath("/patients/uniri")).toBeNull();
    expect(patientIdFromPath(`/appointments?patient=${ID}`)).toBeNull();
    expect(patientIdFromPath(`/patients/${ID}x`)).toBeNull();
  });
});

describe("withScreenPatient", () => {
  it("gives a patient tool called without a patient the one on the screen", () => {
    expect(withScreenPatient("getPatientSummary", {}, ID)).toEqual({ patientId: ID });
    expect(withScreenPatient("proposeBooking", { startsAtIso: "2027-01-15T10:00:00" }, ID)).toEqual({
      startsAtIso: "2027-01-15T10:00:00",
      patientId: ID,
    });
  });

  it("leaves a patient the model named, by name or by id", () => {
    expect(withScreenPatient("getPatientSummary", { name: "Ion Popa" }, ID)).toEqual({ name: "Ion Popa" });
    expect(withScreenPatient("proposeCancellation", { patientName: "Ion Popa" }, ID)).toEqual({ patientName: "Ion Popa" });
    expect(withScreenPatient("getPatientLabs", { patientId: "other" }, ID)).toEqual({ patientId: "other" });
  });

  it("does nothing without a screen patient or for a tool that takes none", () => {
    expect(withScreenPatient("getPatientSummary", {}, null)).toEqual({});
    expect(withScreenPatient("getSchedule", {}, ID)).toEqual({});
  });
});
