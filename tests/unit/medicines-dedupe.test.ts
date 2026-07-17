import { describe, expect, it } from "vitest";

import { dedupeByCim } from "@/features/medicines/sync/engine";

describe("dedupeByCim", () => {
  it("collapses duplicate cim_codes to the last occurrence", () => {
    const rows = [
      { cimCode: "W1", name: "a" },
      { cimCode: "W2", name: "b" },
      { cimCode: "W1", name: "a-newer" },
    ];
    const out = dedupeByCim(rows);
    expect(out).toHaveLength(2);
    expect(out.find((r) => r.cimCode === "W1")!.name).toBe("a-newer");
  });

  it("returns the same array reference when there are no duplicates", () => {
    const rows = [{ cimCode: "W1" }, { cimCode: "W2" }];
    expect(dedupeByCim(rows)).toBe(rows);
  });

  it("preserves first-seen order", () => {
    const rows = [
      { cimCode: "W3" },
      { cimCode: "W1" },
      { cimCode: "W3" },
      { cimCode: "W2" },
    ];
    expect(dedupeByCim(rows).map((r) => r.cimCode)).toEqual(["W3", "W1", "W2"]);
  });
});
