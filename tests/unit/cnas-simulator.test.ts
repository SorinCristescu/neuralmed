import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { getInsuredEnvelope, parseGetInsuredResponse } from "@/lib/cnas/insured";
import { getReferralEnvelope, parseGetReferralResponse } from "@/lib/cnas/referral";
import { insuredXml, referralXml, simulateCnas } from "@/lib/cnas/simulator";

// The CNAS simulator (demo deployment + services/cnas-mock) must answer in
// shapes the real parsers accept, and its result XML must pass the official
// v3.7.32 schemas.

const xsd = (rel: string) =>
  fileURLToPath(new URL(`../../src/lib/cnas/schemas/v3.7.32/xsd/${rel}`, import.meta.url));

function hasXmllint(): boolean {
  try {
    execFileSync("xmllint", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("CNAS simulator", () => {
  it("even CNP → insured, odd → not insured, 0 → fault", () => {
    const at = new Date("2026-10-19T00:00:00Z");
    const insured = parseGetInsuredResponse(simulateCnas(getInsuredEnvelope("1800101221142", at)).body);
    expect(insured).toMatchObject({ ok: true, status: "insured", cid: "12345678901234567890" });
    const not = parseGetInsuredResponse(simulateCnas(getInsuredEnvelope("1800101221143", at)).body);
    expect(not).toMatchObject({ ok: true, status: "not_insured" });
    const fault = simulateCnas(getInsuredEnvelope("1800101221140", at));
    expect(fault.httpStatus).toBe(500);
    expect(parseGetInsuredResponse(fault.body)).toMatchObject({ ok: false, error: "fault" });
  });

  it("series CJCAS → referral found and valid; anything else → not found", () => {
    const q = { serial: "CJCAS", number: "1", cnp: "1800101221142", stencil: "C12345" };
    const found = parseGetReferralResponse(simulateCnas(getReferralEnvelope("clinic", q)).body, q);
    expect(found).toMatchObject({ ok: true, valid: true });
    const q2 = { ...q, serial: "XX" };
    const missing = parseGetReferralResponse(simulateCnas(getReferralEnvelope("lab", q2)).body, q2);
    expect(missing).toMatchObject({ ok: true, valid: false, referral: null });
  });

  it.skipIf(!hasXmllint())("its result XML passes the official XSDs", () => {
    const dir = mkdtempSync(join(tmpdir(), "cnas-sim-"));
    const files: [string, string, string][] = [
      ["a.xml", `<?xml version="1.0"?>${insuredXml("1800101221142")}`, "validare/GetInsuredResponse.xsd"],
      ["b.xml", `<?xml version="1.0"?>${insuredXml("1800101221143")}`, "validare/GetInsuredResponse.xsd"],
      [
        "c.xml",
        `<?xml version="1.0"?>${referralXml({ serial: "CJCAS", number: "1", cnp: "1800101221142", stencil: "C12345" })}`,
        "validare/GetReferralResponse.xsd",
      ],
    ];
    for (const [name, body, schema] of files) {
      writeFileSync(join(dir, name), body);
      expect(() =>
        execFileSync("xmllint", ["--noout", "--schema", xsd(schema), join(dir, name)], { stdio: "pipe" }),
      ).not.toThrow();
    }
  });
});
