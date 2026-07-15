import { describe, expect, it } from "vitest";

import {
  fingerprintHeaders,
  normalizeHeader,
} from "@/features/medicines/sync/fingerprint";

// Schema fingerprinting (brief §4.2): the anti-silent-corruption guard.
// Cosmetic header noise (case, diacritics, whitespace) must NOT drift;
// renames and reorders MUST drift.

describe("normalizeHeader", () => {
  it("trims, lowercases, collapses whitespace", () => {
    expect(normalizeHeader("  Cod   CIM ")).toBe("cod cim");
  });

  it("strips Romanian diacritics", () => {
    expect(normalizeHeader("Denumire comercială")).toBe("denumire comerciala");
    expect(normalizeHeader("Formă farmaceutică")).toBe("forma farmaceutica");
    expect(normalizeHeader("Deținător APP")).toBe("detinator app");
    // ș/ț with comma-below (the correct Romanian codepoints) too
    expect(normalizeHeader("Preț referință")).toBe("pret referinta");
  });
});

describe("fingerprintHeaders", () => {
  const canonical = ["cod cim", "denumire comerciala", "dci"];

  it("is stable across cosmetic display noise", () => {
    expect(
      fingerprintHeaders(["Cod CIM ", "Denumire  Comercială", "DCI"]),
    ).toBe(fingerprintHeaders(canonical));
  });

  it("drifts on a renamed column", () => {
    expect(fingerprintHeaders(["cod cim", "denumire", "dci"])).not.toBe(
      fingerprintHeaders(canonical),
    );
  });

  it("drifts on reordered columns", () => {
    expect(
      fingerprintHeaders(["denumire comerciala", "cod cim", "dci"]),
    ).not.toBe(fingerprintHeaders(canonical));
  });

  it("drifts on an added column", () => {
    expect(
      fingerprintHeaders([...canonical, "coloana noua"]),
    ).not.toBe(fingerprintHeaders(canonical));
  });
});
