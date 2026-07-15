import { describe, expect, it } from "vitest";

import {
  diffScd2,
  normalizeDate,
  normalizeNumber,
  Scd2BackdatedError,
} from "@/features/medicines/sync/scd2";

// SCD2 open/close semantics (brief §2.2): versions never overlap, identical
// values never create a new version (§2.5), same-valid_from republication is
// an in-place correction, backdating fails loud.

const incoming = (key: string, validFrom: string, retail: number | null) => ({
  key,
  validFrom,
  values: { retail },
});
const open = (id: string, key: string, validFrom: string, retail: number | null) => ({
  id,
  key,
  validFrom,
  values: { retail },
});

describe("diffScd2", () => {
  it("opens a first version for an unseen key", () => {
    const plan = diffScd2([incoming("X", "2026-03-01", 10)], []);
    expect(plan.opens).toHaveLength(1);
    expect(plan.closes).toHaveLength(0);
  });

  it("identical values → no new version (idempotency §2.5)", () => {
    const plan = diffScd2(
      [incoming("X", "2026-07-01", 10)],
      [open("v1", "X", "2026-03-01", 10)],
    );
    expect(plan.opens).toHaveLength(0);
    expect(plan.closes).toHaveLength(0);
    expect(plan.unchanged).toBe(1);
  });

  it("changed values → close old at new valid_from, open new", () => {
    const plan = diffScd2(
      [incoming("X", "2026-07-01", 12)],
      [open("v1", "X", "2026-03-01", 10)],
    );
    expect(plan.closes).toEqual([{ id: "v1", validTo: "2026-07-01" }]);
    expect(plan.opens).toEqual([incoming("X", "2026-07-01", 12)]);
  });

  it("same valid_from, different values → in-place correction, no new version", () => {
    const plan = diffScd2(
      [incoming("X", "2026-03-01", 11)],
      [open("v1", "X", "2026-03-01", 10)],
    );
    expect(plan.corrections).toEqual([{ id: "v1", values: { retail: 11 } }]);
    expect(plan.opens).toHaveLength(0);
    expect(plan.closes).toHaveLength(0);
  });

  it("a backdated version fails loud (§2.2 — history is never rewritten silently)", () => {
    expect(() =>
      diffScd2(
        [incoming("X", "2026-01-01", 12)],
        [open("v1", "X", "2026-03-01", 10)],
      ),
    ).toThrow(Scd2BackdatedError);
  });
});

describe("normalizeNumber (Romanian formats)", () => {
  it.each([
    ["12,50", "12.50"],
    ["1.234,56", "1234.56"],
    ["1234.56", "1234.56"],
    ["7", "7"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeNumber(input)).toBe(expected);
  });
  it("empty → null, junk → undefined", () => {
    expect(normalizeNumber("  ")).toBeNull();
    expect(normalizeNumber("n/a")).toBeUndefined();
  });
});

describe("normalizeDate", () => {
  it.each([
    ["01.03.2026", "2026-03-01"],
    ["1.3.2026", "2026-03-01"],
    ["2026-03-01", "2026-03-01"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeDate(input)).toBe(expected);
  });
  it("junk → undefined", () => {
    expect(normalizeDate("martie")).toBeUndefined();
  });
});
