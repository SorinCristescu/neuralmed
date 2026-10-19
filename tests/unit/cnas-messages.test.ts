import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";

import { cnasUsername, ocspUrl, portForProvider, serviceUrl } from "@/lib/cnas/endpoints";
import { getInsuredEnvelope, parseGetInsuredResponse } from "@/lib/cnas/insured";
import { getReferralEnvelope, parseGetReferralResponse } from "@/lib/cnas/referral";
import { escapeXml, parseSoapResponse } from "@/lib/cnas/soap";

// docs/cnas-pias-integration.md §1–4. The fixtures under tests/fixtures/cnas
// validate against the official v3.7.32 XSDs (checked below with xmllint when
// it is installed), so the parsers are tested on what CNAS is specified to
// send, not on what we imagine.

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../fixtures/cnas/${name}`, import.meta.url)), "utf8");
const xsd = (rel: string) =>
  fileURLToPath(new URL(`../../src/lib/cnas/schemas/v3.7.32/xsd/${rel}`, import.meta.url));

/** How Axis wraps a returned XML string (rpc/encoded, escaped). */
function soapReturn(op: string, inner: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ` +
    `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soapenv:Body>` +
    `<ns1:${op}Response xmlns:ns1="urn:x" soapenv:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
    `<${op}Return xsi:type="soapenc:string" xmlns:soapenc="http://schemas.xmlsoap.org/soap/encoding/">` +
    escapeXml(inner) +
    `</${op}Return></ns1:${op}Response></soapenv:Body></soapenv:Envelope>`
  );
}

const FAULT =
  `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body>` +
  `<soapenv:Fault><faultcode>soapenv:Server.userException</faultcode>` +
  `<faultstring>java.lang.Exception: CNP invalid</faultstring></soapenv:Fault>` +
  `</soapenv:Body></soapenv:Envelope>`;

function wellFormed(xml: string): boolean {
  let ok = true;
  new DOMParser({
    errorHandler: { warning: () => undefined, error: () => (ok = false), fatalError: () => (ok = false) },
  }).parseFromString(xml, "text/xml");
  return ok;
}

function hasXmllint(): boolean {
  try {
    execFileSync("xmllint", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("CNAS endpoints", () => {
  it("builds production and test URLs, SIPE on its own host", () => {
    expect(serviceUrl("prod", "SiuiInsuredWS", 443)).toBe(
      "https://www.siui.ro/svapntws/services/SiuiInsuredWS",
    );
    expect(serviceUrl("test", "EPrescriptionWS", 443)).toBe(
      "https://testsipe.siui.ro/svapntws/services/EPrescriptionWS",
    );
    expect(ocspUrl("prod", 444)).toBe("https://www.siui.ro:444/OCSP/validator");
  });

  it("uses port 444 only for AlfaSign and CertDigital certificates", () => {
    expect(portForProvider("certsign")).toBe(443);
    expect(portForProvider("alfasign")).toBe(444);
    expect(portForProvider("certdigital")).toBe(444);
  });

  it("forms the Basic user as CUI_CODCAS", () => {
    expect(cnasUsername("RO12345678", " cj")).toBe("12345678_CJ");
  });
});

describe("getInsured", () => {
  it("builds a well-formed rpc/encoded envelope with escaped parts", () => {
    const env = getInsuredEnvelope("1800101221144", new Date("2026-10-19T00:00:00Z"));
    expect(wellFormed(env)).toBe(true);
    expect(env).toContain('<ns1:getInsured xmlns:ns1="http://webservices.utils.svapnt.siveco.ro"');
    expect(env).toContain('<pid xsi:type="soapenc:string">1800101221144</pid>');
    expect(env).toContain('<requestDate xsi:type="xsd:dateTime">2026-10-19T00:00:00.000Z</requestDate>');
  });

  it("parses an insured person with CID, category and state", () => {
    const r = parseGetInsuredResponse(soapReturn("getInsured", fixture("insured-ok.xml")));
    expect(r).toEqual({
      ok: true,
      status: "insured",
      cid: "12345678901234567890",
      categories: [{ code: "ANGAJAT", validFrom: "2026-01-01", validTo: "2026-12-31" }],
      states: [{ code: "ASIGURAT", validFrom: "2026-01-01", validTo: null }],
    });
  });

  it("parses a person who is not insured", () => {
    const r = parseGetInsuredResponse(soapReturn("getInsured", fixture("insured-not.xml")));
    expect(r).toMatchObject({ ok: true, status: "not_insured", cid: null, categories: [] });
  });

  it("surfaces a SOAP fault and refuses garbage", () => {
    expect(parseGetInsuredResponse(FAULT)).toEqual({
      ok: false,
      error: "fault",
      message: "java.lang.Exception: CNP invalid",
    });
    expect(parseGetInsuredResponse("<html>502 Bad Gateway</html>")).toMatchObject({ ok: false });
    expect(parseGetInsuredResponse(soapReturn("getInsured", "<x/>"))).toMatchObject({
      ok: false,
      error: "malformed",
    });
  });
});

describe("getClinicReferral", () => {
  const q = { serial: "cjcas", number: "0001234", cnp: "1800101221144", stencil: "c12345" };

  it("builds the four mandatory parts in order, normalised", () => {
    const env = getReferralEnvelope("clinic", q);
    expect(wellFormed(env)).toBe(true);
    expect(env).toContain(
      '<ns1:getClinicReferral xmlns:ns1="http://siuiValidate.webservices.utils.svapnt.siveco.ro"',
    );
    expect(env.indexOf("<serial")).toBeLessThan(env.indexOf("<number"));
    expect(env.indexOf("<number")).toBeLessThan(env.indexOf("<pid"));
    expect(env.indexOf("<pid")).toBeLessThan(env.indexOf("<stencil"));
    expect(env).toContain(">CJCAS</serial>");
    expect(env).toContain(">C12345</stencil>");
    expect(getReferralEnvelope("lab", q)).toContain("<ns1:getLabReferral");
  });

  it("accepts a referral that matches what was typed", () => {
    const r = parseGetReferralResponse(soapReturn("getClinicReferral", fixture("referral-ok.xml")), q);
    expect(r).toMatchObject({
      ok: true,
      valid: true,
      errors: [],
      referral: { stencilNo: "C12345", ticketType: "specialist", diagnostic: "I10", insuranceHouse: "CJ" },
    });
  });

  it("marks a referral for another patient as not valid", () => {
    const r = parseGetReferralResponse(soapReturn("getClinicReferral", fixture("referral-ok.xml")), {
      ...q,
      cnp: "2900101221144",
    });
    expect(r).toMatchObject({ ok: true, valid: false });
  });

  it("reports blocking errors and a missing referral", () => {
    const body =
      `<response xmlns="http://www.cnas.ro/siui/2.0" responseDate="2026-10-19T10:00:00">` +
      `<errors><error code="E123" errorType="1">Bilet inexistent</error></errors></response>`;
    const r = parseGetReferralResponse(soapReturn("getClinicReferral", body), q);
    expect(r).toEqual({
      ok: true,
      valid: false,
      referral: null,
      errors: [{ code: "E123", type: "error", text: "Bilet inexistent" }],
    });
  });
});

describe.skipIf(!hasXmllint())("fixtures follow the official CNAS schemas", () => {
  for (const [file, schema] of [
    ["insured-ok.xml", "validare/GetInsuredResponse.xsd"],
    ["insured-not.xml", "validare/GetInsuredResponse.xsd"],
    ["referral-ok.xml", "validare/GetReferralResponse.xsd"],
  ] as const) {
    it(file, () => {
      const path = fileURLToPath(new URL(`../fixtures/cnas/${file}`, import.meta.url));
      expect(() =>
        execFileSync("xmllint", ["--noout", "--schema", xsd(schema), path], { stdio: "pipe" }),
      ).not.toThrow();
    });
  }
});

it("SOAP parser takes the first return value", () => {
  expect(parseSoapResponse(soapReturn("x", "abc"))).toEqual({ kind: "return", value: "abc" });
});

describe("CNAS dev override", () => {
  it("points at a local fake CNAS only outside production, and only to localhost", () => {
    const env = process.env as Record<string, string | undefined>;
    const prevBase = env.CNAS_DEV_BASE_URL;
    const prevNode = env.NODE_ENV;
    try {
      env.CNAS_DEV_BASE_URL = "https://127.0.0.1:8443";
      env.NODE_ENV = "test";
      expect(serviceUrl("test", "SiuiInsuredWS", 443)).toBe(
        "https://127.0.0.1:8443/svapntws/services/SiuiInsuredWS",
      );
      env.NODE_ENV = "production";
      expect(serviceUrl("test", "SiuiInsuredWS", 443)).toBe(
        "https://testsiui.siui.ro/svapntws/services/SiuiInsuredWS",
      );
      env.NODE_ENV = "test";
      env.CNAS_DEV_BASE_URL = "https://evil.example";
      expect(serviceUrl("prod", "SiuiInsuredWS", 443)).toBe(
        "https://www.siui.ro/svapntws/services/SiuiInsuredWS",
      );
    } finally {
      env.CNAS_DEV_BASE_URL = prevBase;
      env.NODE_ENV = prevNode;
    }
  });
});
