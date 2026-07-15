import { describe, expect, it } from "vitest";

import {
  groupByDci,
  type MedicineHit,
} from "@/features/medicines/search-grouping";

// DCI grouping (brief §7.2): collapse package duplicates at display time on
// dci + concentration + pharm_form, WITHOUT ever losing the cim_code — the
// physician sees one "Ramipril 5 mg comprimate" entry but every leaf keeps
// its exact CIM for billing and versioning.

const hit = (over: Partial<MedicineHit> & { cimCode: string }): MedicineHit => ({
  commercialName: "Brand",
  dci: "ramipril",
  concentration: "5 mg",
  pharmForm: "comprimate",
  ...over,
});

describe("groupByDci", () => {
  it("collapses same-substance packages into one group, keeping every cim_code", () => {
    const groups = groupByDci([
      hit({ cimCode: "W001", commercialName: "Tritace 5mg" }),
      hit({ cimCode: "W002", commercialName: "Ramipril Terapia 5mg" }),
      hit({ cimCode: "W003", commercialName: "Hartil 5mg" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("ramipril 5 mg comprimate");
    expect(groups[0].items.map((i) => i.cimCode)).toEqual(["W001", "W002", "W003"]);
  });

  it("separates different concentrations of the same substance", () => {
    const groups = groupByDci([
      hit({ cimCode: "W001", concentration: "5 mg" }),
      hit({ cimCode: "W002", concentration: "10 mg" }),
    ]);
    expect(groups).toHaveLength(2);
  });

  it("does not merge medicines with no DCI (falls back to cim_code)", () => {
    const groups = groupByDci([
      hit({ cimCode: "W001", dci: null, commercialName: "Ceva" }),
      hit({ cimCode: "W002", dci: null, commercialName: "Altceva" }),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].label).toBe("Ceva");
  });

  it("preserves rank order (a group ranks by its first/best hit)", () => {
    const groups = groupByDci([
      hit({ cimCode: "A1", dci: "aspirina", concentration: "100 mg" }),
      hit({ cimCode: "B1", dci: "ramipril", concentration: "5 mg" }),
      hit({ cimCode: "A2", dci: "aspirina", concentration: "100 mg" }),
    ]);
    expect(groups.map((g) => g.dci)).toEqual(["aspirina", "ramipril"]);
    expect(groups[0].items.map((i) => i.cimCode)).toEqual(["A1", "A2"]);
  });
});
