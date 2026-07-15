// Change classification (brief §4.3) — HITL calibrated to risk, pure.
// Routine reference-data churn applies itself; anything that smells wrong
// waits for a human. Governing rule: uncertainty → escalation, NEVER the
// reverse. Any anomaly blocks the whole apply (§2.3 all-or-nothing).

export type Anomaly = { kind: string; payload: Record<string, unknown> };

export type Tolerances = {
  priceJumpPct: number;
  massChangePct: number;
  rowDropPct: number;
};

const SUSPENDED_RE = /suspend|retras|withdraw/i;

export function classifyAnmdmr(input: {
  added: number;
  changed: {
    cimCode: string;
    beforeStatus: string | null;
    afterStatus: string | null;
  }[];
  removedCims: string[];
  prescribedRemovedCims: string[]; // removed ∩ prescribed in last 12 months
  rowsIn: number;
  previousRowsIn: number | null;
  hadPriorState: boolean; // DB held medicines before this run (skip mass_change on bootstrap)
  tolerances: Tolerances;
}): Anomaly[] {
  const anomalies: Anomaly[] = [];

  // §4.3: app_status → suspended/withdrawn is safety-relevant.
  const statusChanged = input.changed.filter(
    (c) =>
      c.afterStatus &&
      c.afterStatus !== c.beforeStatus &&
      SUSPENDED_RE.test(c.afterStatus),
  );
  if (statusChanged.length > 0) {
    anomalies.push({
      kind: "status_change",
      payload: {
        source: "anmdmr",
        medicines: statusChanged.slice(0, 100).map((c) => ({
          cimCode: c.cimCode,
          from: c.beforeStatus,
          to: c.afterStatus,
        })),
        count: statusChanged.length,
      },
    });
  }

  // §4.3: a disappearance is routine ONLY for never-prescribed medicines —
  // physicians may be prescribing something no longer authorised.
  if (input.prescribedRemovedCims.length > 0) {
    anomalies.push({
      kind: "withdrawn_active_medicine",
      payload: {
        source: "anmdmr",
        cimCodes: input.prescribedRemovedCims.slice(0, 100),
        count: input.prescribedRemovedCims.length,
      },
    });
  }

  anomalies.push(
    ...classifyVolume("anmdmr", {
      changedTotal: input.added + input.changed.length + input.removedCims.length,
      rowsIn: input.rowsIn,
      previousRowsIn: input.previousRowsIn,
      hadPriorState: input.hadPriorState,
      tolerances: input.tolerances,
    }),
  );
  return anomalies;
}

export function classifyPrices(input: {
  jumps: {
    cimCode: string;
    field: string;
    from: number;
    to: number;
  }[]; // caller pre-computes; this validates against tolerance
  changedTotal: number; // opens + closes + corrections
  rowsIn: number;
  previousRowsIn: number | null;
  hadPriorState: boolean;
  tolerances: Tolerances;
}): Anomaly[] {
  const anomalies: Anomaly[] = [];
  const beyond = input.jumps.filter(
    (j) =>
      j.from > 0 &&
      Math.abs(j.to - j.from) / j.from > input.tolerances.priceJumpPct / 100,
  );
  if (beyond.length > 0) {
    // §4.3 price_jump: usually a parse error, occasionally real.
    anomalies.push({
      kind: "price_jump",
      payload: {
        source: "canamed",
        tolerancePct: input.tolerances.priceJumpPct,
        jumps: beyond.slice(0, 100),
        count: beyond.length,
      },
    });
  }
  anomalies.push(
    ...classifyVolume("canamed", {
      changedTotal: input.changedTotal,
      rowsIn: input.rowsIn,
      previousRowsIn: input.previousRowsIn,
      hadPriorState: input.hadPriorState,
      tolerances: input.tolerances,
    }),
  );
  return anomalies;
}

export function classifyReimbursement(input: {
  changedTotal: number;
  rowsIn: number;
  previousRowsIn: number | null;
  hadPriorState: boolean;
  tolerances: Tolerances;
}): Anomaly[] {
  // §4.3: sublist/reference-price updates are routine; volume guards only.
  return classifyVolume("cnas", input);
}

// mass_change is a parse-corruption detector for BULK files; a small delta
// file (CNAS C2 modifications are a handful of rows, 100% "changed" by
// design) can never be a mass change. Below this row count the ±% guard is
// noise, not signal.
export const MASS_CHANGE_MIN_ROWS = 50;

function classifyVolume(
  source: string,
  input: {
    changedTotal: number;
    rowsIn: number;
    previousRowsIn: number | null;
    hadPriorState: boolean;
    tolerances: Tolerances;
  },
): Anomaly[] {
  const anomalies: Anomaly[] = [];

  // §4.3 mass_change: almost always a parsing/format problem. Skipped on
  // bootstrap (empty prior state — a 100%-new import is expected then).
  if (
    input.hadPriorState &&
    input.rowsIn >= MASS_CHANGE_MIN_ROWS &&
    input.changedTotal / input.rowsIn > input.tolerances.massChangePct / 100
  ) {
    anomalies.push({
      kind: "mass_change",
      payload: {
        source,
        changedTotal: input.changedTotal,
        rowsIn: input.rowsIn,
        thresholdPct: input.tolerances.massChangePct,
      },
    });
  }

  // §4.3 row_count_drop: truncated download.
  if (
    input.previousRowsIn !== null &&
    input.previousRowsIn > 0 &&
    input.rowsIn < input.previousRowsIn * (1 - input.tolerances.rowDropPct / 100)
  ) {
    anomalies.push({
      kind: "row_count_drop",
      payload: {
        source,
        rowsIn: input.rowsIn,
        previousRowsIn: input.previousRowsIn,
        thresholdPct: input.tolerances.rowDropPct,
      },
    });
  }
  return anomalies;
}
