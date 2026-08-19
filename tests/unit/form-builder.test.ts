import { describe, expect, it } from "vitest";

import { newField, PALETTE, suggestKey, uniqueKey } from "@/features/forms/builder";
import { FIELD_KEY_PATTERN, formFieldSchema } from "@/features/forms/schema";
import {
  IMPLEMENTED_SAFETY_TYPES,
  safetyRenderingFor,
} from "@/features/forms/safety-types";

describe("suggestKey", () => {
  it("folds RO diacritics and snake_cases", () => {
    expect(suggestKey("Tensiune arterială")).toBe("tensiune_arteriala");
    expect(suggestKey("Înălțime (cm)")).toBe("inaltime_cm");
    expect(suggestKey("Șold / Țesut")).toBe("sold_tesut");
  });

  it("always yields a contract-valid key", () => {
    for (const label of ["123 zile", "  ", "!!!", "Ăă", "Data nașterii"]) {
      expect(FIELD_KEY_PATTERN.test(suggestKey(label)), label).toBe(true);
    }
  });
});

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
  });

  // Audit W0-1 / W2. The builder describes each safety type to the authoring
  // physician as a behaviour the system performs, so the palette must never
  // offer one the runtime does not implement. `red_flag` was offered for
  // months with the hint "orice valoare pozitivă escaladează către medic"
  // while no escalation code existed anywhere.
  //
  // Asserted against the REGISTRY rather than a list copied into this file:
  // a hardcoded set here would be a fourth place to keep in step, which is the
  // duplication the registry exists to end.
  it("the palette offers only safety types with a registry policy", () => {
    const implemented = new Set(IMPLEMENTED_SAFETY_TYPES);
    for (const safetyType of PALETTE.map((p) => p.safetyType).filter(Boolean)) {
      expect(
        implemented.has(safetyType as string),
        `palette offers "${safetyType}" — it has no policy in safety-types.ts`,
      ).toBe(true);
    }
  });

  it("every registry safety type resolves on both surfaces, and never silently", () => {
    // The defect this guards (audit S-2): a safety type falling through to its
    // base input on one surface while being hard-gated on another.
    for (const safetyType of IMPLEMENTED_SAFETY_TYPES) {
      for (const surface of ["cabinet", "patient"] as const) {
        const rendering = safetyRenderingFor({ safetyType } as never, surface);
        expect(rendering, `${safetyType} on ${surface}`).not.toBeNull();
        expect(["catalogue", "declared", "unsupported"]).toContain(rendering!.kind);
      }
    }
  });

  it("an unimplemented safety type is refused, not degraded to a text box", () => {
    // The property under test is the registry's fallback: a type with NO
    // policy must render as explicitly refused rather than quietly becoming
    // the base input it is declared as (audit S-2).
    //
    // This used to use `red_flag` as its example. W7 implemented it, so the
    // example had to change — and a fabricated name is the better one anyway:
    // the test now cannot pass or fail for a reason other than the fallback
    // itself, whereas before it would have silently started testing nothing
    // the day `red_flag` gained a policy.
    const rendering = safetyRenderingFor(
      { safetyType: "not_a_real_safety_type" } as never,
      "patient",
    );
    expect(rendering?.kind).toBe("unsupported");
  });

  it("red_flag has a policy again — W7 built the escalation it promised", () => {
    // The W0-1 regression, from the other side. `red_flag` was offered in the
    // builder for months with the hint "orice valoare pozitivă escaladează
    // către medic" while no escalation code existed anywhere; W0 removed the
    // policy so the field refused instead of lying. This asserts it is back
    // AND that both surfaces resolve — if someone removes the escalation, the
    // policy must go with it.
    expect(IMPLEMENTED_SAFETY_TYPES).toContain("red_flag");
    for (const surface of ["cabinet", "patient"] as const) {
      const r = safetyRenderingFor({ safetyType: "red_flag" } as never, surface);
      expect(r?.kind, surface).toBe("declared");
    }
  });

  it("a patient may declare medication but may never code a diagnosis", () => {
    // Spec §10.2. The asymmetry is the point: both were plain text before.
    expect(safetyRenderingFor({ safetyType: "medication" } as never, "patient")?.kind).toBe(
      "declared",
    );
    expect(safetyRenderingFor({ safetyType: "icd10" } as never, "patient")?.kind).toBe(
      "unsupported",
    );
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
