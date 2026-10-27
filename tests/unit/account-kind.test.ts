import { describe, expect, it } from "vitest";

import { signUpStart } from "@/features/auth/sign-up-start";
import { isPatientAccount, landingFor } from "@/lib/auth/account-kind";

// Ticket #85: who an account is for, chosen at sign-up, and where it lands.

describe("isPatientAccount", () => {
  it("is a patient when chosen at sign-up or created by a cabinet's registration", () => {
    expect(isPatientAccount({ unsafeMetadata: { userType: "patient" } })).toBe(true);
    expect(isPatientAccount({ publicMetadata: { userType: "patient" } })).toBe(true);
    expect(isPatientAccount({ publicMetadata: {}, unsafeMetadata: {} })).toBe(false);
    expect(isPatientAccount(null)).toBe(false);
  });
});

describe("landingFor", () => {
  it("puts the cabinet before the portal: a doctor who is also a patient opens the cabinet", () => {
    expect(landingFor({ platformStaff: false, orgId: "org_1", patient: true })).toBe("/dashboard");
    expect(landingFor({ platformStaff: false, orgId: null, patient: true })).toBe("/portal");
    expect(landingFor({ platformStaff: true, orgId: "org_1", patient: false })).toBe("/platform/today");
  });
});

describe("signUpStart", () => {
  it("asks first, unless a link already says who the account is for", () => {
    expect(signUpStart({})).toEqual({ step: "choose" });
    expect(signUpStart({ ca: "pacient" })).toEqual({ step: "email", kind: "patient" });
    expect(signUpStart({ ca: "cabinet" })).toEqual({ step: "email", kind: "cabinet" });
    expect(signUpStart({ ca: "altceva" })).toEqual({ step: "choose" });
  });

  it("never asks someone invited into a cabinet", () => {
    expect(signUpStart({ __clerk_ticket: "tkt_1", ca: "pacient" })).toEqual({ step: "ticket", ticket: "tkt_1" });
  });
});
