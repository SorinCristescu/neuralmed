import { describe, expect, it } from "vitest";

import { formatLei, NO_PRICES_INSTRUCTION, parseLeiToCents, receptionPrices } from "@/features/visit-types/pricing";

// Organizație › Prețuri (7.7): the visit types are the one price list. The
// Recepția AI says a price only when the cabinet allows it; the doctor's
// assistant always sees them (tools.read.ts, unchanged).

describe("parseLeiToCents", () => {
  it("reads whole lei and decimals with a comma or a point", () => {
    expect(parseLeiToCents("250")).toBe(25000);
    expect(parseLeiToCents("250,50")).toBe(25050);
    expect(parseLeiToCents(" 99.9 ")).toBe(9990);
    expect(parseLeiToCents("0")).toBe(0);
  });

  it("refuses what is not an amount", () => {
    expect(parseLeiToCents("")).toBeNull();
    expect(parseLeiToCents("abc")).toBeNull();
    expect(parseLeiToCents("-5")).toBeNull();
    expect(parseLeiToCents("1.2.3")).toBeNull();
    expect(parseLeiToCents("100001")).toBeNull();
  });
});

describe("receptionPrices", () => {
  const types = [
    { name: "Consultație cardiologie", priceCents: 30000, active: true },
    { name: "Ecocardiografie", priceCents: 35050, active: true },
    { name: "Control gratuit", priceCents: 0, active: true },
    { name: "Serviciu retras", priceCents: 50000, active: false },
  ];

  it("with the switch on, the active priced visit types", () => {
    expect(receptionPrices(types, true)).toEqual([
      { label: "Consultație cardiologie", amountRON: 300 },
      { label: "Ecocardiografie", amountRON: 350.5 },
    ]);
  });

  it("with the switch off, an instruction to hand over instead of a number", () => {
    expect(receptionPrices(types, false)).toBe(NO_PRICES_INSTRUCTION);
  });

  it("with the switch on but no price set, the same instruction", () => {
    expect(receptionPrices([{ name: "Control", priceCents: 0, active: true }], true)).toBe(NO_PRICES_INSTRUCTION);
  });
});

describe("formatLei", () => {
  it("whole lei without decimals, otherwise two with a comma", () => {
    expect(formatLei(30000)).toBe("300 lei");
    expect(formatLei(15050)).toBe("150,50 lei");
    expect(formatLei(0)).toBe("0 lei");
  });
});
