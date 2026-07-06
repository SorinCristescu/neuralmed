import { describe, expect, it } from "vitest";

import { newField, PALETTE, uniqueKey } from "@/features/forms/builder";
import { formFieldSchema } from "@/features/forms/schema";

describe("uniqueKey", () => {
  it("returns the base when free, suffixes when taken", () => {
    expect(uniqueKey("camp_text", new Set())).toBe("camp_text");
    expect(uniqueKey("camp_text", new Set(["camp_text"]))).toBe("camp_text_2");
    expect(uniqueKey("camp_text", new Set(["camp_text", "camp_text_2"]))).toBe(
      "camp_text_3",
    );
  });
});

describe("newField", () => {
  it("every palette item produces a contract-valid field", () => {
    for (const item of PALETTE) {
      const field = newField(item, new Set());
      const parsed = formFieldSchema.safeParse(field);
      expect(parsed.success, `palette item ${item.id} → valid field`).toBe(true);
    }
  });

  it("safety items carry their safetyType and base input type", () => {
    const icd = newField(PALETTE.find((p) => p.id === "safety-icd10")!, new Set());
    expect(icd).toMatchObject({ type: "text", safetyType: "icd10", key: "diagnostic" });

    const med = newField(PALETTE.find((p) => p.id === "safety-medication")!, new Set());
    expect(med).toMatchObject({ type: "textarea", safetyType: "medication" });

    const flag = newField(PALETTE.find((p) => p.id === "safety-red-flag")!, new Set());
    expect(flag).toMatchObject({ type: "checkbox", safetyType: "red_flag" });
  });

  it("option-bearing types get starter options; keys never collide", () => {
    const existing = new Set<string>();
    const scale = newField(PALETTE.find((p) => p.id === "scale")!, existing);
    expect(scale.options).toHaveLength(10);
    existing.add(scale.key);

    const again = newField(PALETTE.find((p) => p.id === "scale")!, existing);
    expect(again.key).not.toBe(scale.key);

    const select = newField(PALETTE.find((p) => p.id === "select")!, existing);
    expect(select.options?.length).toBeGreaterThan(0);
  });
});
