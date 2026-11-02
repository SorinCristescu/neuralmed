import { describe, expect, it } from "vitest";

import { canReportNotHeld, isReportReason, REPORT_REASONS, reportStage } from "@/features/telemedicine/reports";

// «Nu s-a ținut» (#256, Q-B9, Q-E2): the patient may say so within 24 h of a
// Teleconsultație marked held; the cabinet answers, the Platform decides.

const closedAt = new Date("2026-11-06T08:00:00Z");
const after = (h: number) => new Date(closedAt.getTime() + h * 3_600_000);

describe("canReportNotHeld", () => {
  it("is open for 24 h after a held Teleconsultație", () => {
    expect(canReportNotHeld({ outcome: "completed", decidedAt: closedAt }, after(23.9))).toBe(true);
    expect(canReportNotHeld({ outcome: "converted", decidedAt: closedAt }, after(1))).toBe(true);
    expect(canReportNotHeld({ outcome: "completed", decidedAt: closedAt }, after(24.1))).toBe(false);
  });
  it("is not offered when it was already marked not held", () => {
    for (const outcome of ["technical", "doctor_absent", "patient_absent"] as const) {
      expect(canReportNotHeld({ outcome, decidedAt: closedAt }, after(1))).toBe(false);
    }
    expect(canReportNotHeld(null, after(1))).toBe(false);
  });
});

describe("reasons and stages", () => {
  it("are a fixed list", () => {
    expect(Object.keys(REPORT_REASONS)).toEqual(["not_held", "cut_short", "no_doctor", "other"]);
    expect(isReportReason("cut_short")).toBe(true);
    expect(isReportReason("free text")).toBe(false);
  });
  it("go cabinet, then Platform, then decided", () => {
    expect(reportStage({ cabinetAnsweredAt: null, decision: null })).toBe("cabinet");
    expect(reportStage({ cabinetAnsweredAt: closedAt, decision: null })).toBe("platform");
    expect(reportStage({ cabinetAnsweredAt: null, decision: "not_held" })).toBe("decided");
  });
});
