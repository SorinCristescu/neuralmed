import { describe, expect, it } from "vitest";

import { manualSignatureProvider } from "@/lib/signing/manual-provider";
import { signaturePolicy } from "@/lib/signing/policy";
import { providerFor } from "@/lib/signing/registry";

describe("signaturePolicy", () => {
  it("keeps PDFs given to patients on the printed + handwritten path by default", () => {
    for (const kind of ["issued_document", "referral", "medical_certificate", "prescription"] as const) {
      expect(signaturePolicy(kind)).toEqual({ level: "NONE", format: null, required: false });
    }
  });

  it("requires a doctor's CMS signature on an e-prescription sent to SIPE", () => {
    expect(signaturePolicy("cnas_prescription")).toEqual({
      level: "QES",
      format: "CMS",
      required: true,
    });
  });

  it("requires a CMS signature on CNAS reports", () => {
    expect(signaturePolicy("cnas_report")).toEqual({ level: "QES", format: "CMS", required: true });
  });

  it("lets a practice opt its PDFs into a qualified PAdES signature", () => {
    expect(signaturePolicy("referral", { padesForPdfs: true })).toEqual({
      level: "QES",
      format: "PAdES",
      required: true,
    });
    // CNAS formats are not affected by the PDF preference.
    expect(signaturePolicy("cnas_report", { padesForPdfs: true }).format).toBe("CMS");
  });
});

describe("manualSignatureProvider", () => {
  it("returns the bytes untouched and records a handwritten signature", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7 test");
    const session = await manualSignatureProvider.beginSession("manual");
    const [signed] = await manualSignatureProvider.sign({
      documents: [{ id: "d1", bytes }],
      session,
      level: "NONE",
      format: null,
    });
    expect(signed.bytes).toBe(bytes);
    expect(signed.level).toBe("NONE");
    expect(signed.format).toBeNull();
    expect(signed.signedHash).toBeNull();
    expect(signed.unsignedHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses to pretend it made a qualified signature", async () => {
    const session = await manualSignatureProvider.beginSession("manual");
    await expect(
      manualSignatureProvider.sign({
        documents: [{ id: "d1", bytes: new Uint8Array([1]) }],
        session,
        level: "QES",
        format: "PAdES",
      }),
    ).rejects.toThrow(/manual/i);
  });
});

describe("providerFor", () => {
  it("resolves the manual credential type", () => {
    expect(providerFor("manual").id).toBe("manual");
  });

  it("fails loudly for a provider that is not built yet", () => {
    expect(() => providerFor("agent")).toThrow(/not available/i);
  });
});
