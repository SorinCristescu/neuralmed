import { describe, expect, it } from "vitest";

import {
  classifyAnmdmr,
  classifyPrices,
  classifyReimbursement,
  type Tolerances,
} from "@/features/medicines/sync/classify";

// Change classification (brief §4.3): each row of the HITL table. Routine
// churn produces zero anomalies (auto-apply); anything ambiguous produces an
// anomaly that blocks the apply. Governing rule: uncertainty → escalation.

const TOL: Tolerances = { priceJumpPct: 30, massChangePct: 25, rowDropPct: 10 };

const anmdmrBase = {
  added: 0,
  changed: [] as {
    cimCode: string;
    beforeStatus: string | null;
    afterStatus: string | null;
  }[],
  removedCims: [] as string[],
  prescribedRemovedCims: [] as string[],
  rowsIn: 1000,
  previousRowsIn: 1000,
  hadPriorState: true,
  tolerances: TOL,
};

describe("classifyAnmdmr (§4.3)", () => {
  it("a new medicine is routine → no anomaly", () => {
    expect(classifyAnmdmr({ ...anmdmrBase, added: 5 })).toEqual([]);
  });

  it("bootstrap import (no prior state) never triggers mass_change", () => {
    const anomalies = classifyAnmdmr({
      ...anmdmrBase,
      added: 5000,
      rowsIn: 5000,
      previousRowsIn: null,
      hadPriorState: false,
    });
    expect(anomalies).toEqual([]);
  });

  it("a medicine disappearing while NEVER prescribed is routine", () => {
    const anomalies = classifyAnmdmr({
      ...anmdmrBase,
      removedCims: ["X1"],
      prescribedRemovedCims: [],
    });
    expect(anomalies.map((a) => a.kind)).not.toContain("withdrawn_active_medicine");
  });

  it("a medicine disappearing while actively prescribed escalates", () => {
    const anomalies = classifyAnmdmr({
      ...anmdmrBase,
      removedCims: ["X1"],
      prescribedRemovedCims: ["X1"],
    });
    expect(anomalies.map((a) => a.kind)).toContain("withdrawn_active_medicine");
  });

  it("app_status → suspended escalates status_change", () => {
    const anomalies = classifyAnmdmr({
      ...anmdmrBase,
      changed: [{ cimCode: "X1", beforeStatus: "autorizat", afterStatus: "suspendat" }],
    });
    expect(anomalies.map((a) => a.kind)).toContain("status_change");
  });

  it("an ordinary identity edit (not status) is routine", () => {
    const anomalies = classifyAnmdmr({
      ...anmdmrBase,
      changed: [{ cimCode: "X1", beforeStatus: "autorizat", afterStatus: "autorizat" }],
    });
    expect(anomalies).toEqual([]);
  });

  it(">25% of rows changed escalates mass_change (bulk file)", () => {
    const anomalies = classifyAnmdmr({
      ...anmdmrBase,
      changed: Array.from({ length: 300 }, (_, i) => ({
        cimCode: `X${i}`,
        beforeStatus: "autorizat",
        afterStatus: "autorizat",
      })),
      rowsIn: 1000,
    });
    expect(anomalies.map((a) => a.kind)).toContain("mass_change");
  });

  it("row count dropping >10% escalates row_count_drop (truncated download)", () => {
    const anomalies = classifyAnmdmr({
      ...anmdmrBase,
      rowsIn: 800,
      previousRowsIn: 1000,
    });
    expect(anomalies.map((a) => a.kind)).toContain("row_count_drop");
  });
});

describe("classifyPrices (§4.3)", () => {
  const base = {
    jumps: [] as { cimCode: string; field: string; from: number; to: number }[],
    changedTotal: 1,
    rowsIn: 1000,
    previousRowsIn: 1000,
    hadPriorState: true,
    tolerances: TOL,
  };

  it("a price change within ±30% is routine", () => {
    expect(
      classifyPrices({
        ...base,
        jumps: [{ cimCode: "X", field: "priceRetail", from: 10, to: 12 }],
      }),
    ).toEqual([]);
  });

  it("a price change beyond ±30% escalates price_jump", () => {
    const anomalies = classifyPrices({
      ...base,
      jumps: [{ cimCode: "X", field: "priceRetail", from: 10, to: 20 }],
    });
    expect(anomalies.map((a) => a.kind)).toContain("price_jump");
  });
});

describe("classifyReimbursement (§4.3)", () => {
  it("a small delta file (C2 modifications) is routine, never mass_change", () => {
    const anomalies = classifyReimbursement({
      changedTotal: 8, // 100% of an 8-row modification file
      rowsIn: 8,
      previousRowsIn: null,
      hadPriorState: true,
      tolerances: TOL,
    });
    expect(anomalies).toEqual([]);
  });
});
