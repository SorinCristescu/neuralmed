import { parseSoapResponse, parseXmlDocument, rpcEnvelope } from "./soap";

// Incoming referral lookup: SiuiValidateWS.getClinicReferral / getLabReferral
// (docs/cnas-pias-integration.md §4.1; xsd/validare/GetReferralResponse.xsd).
// All four identifiers are mandatory by design, to prevent fishing.

export const VALIDATE_NAMESPACE = "http://siuiValidate.webservices.utils.svapnt.siveco.ro";
const RESPONSE_NS = "http://www.cnas.ro/siui/2.0";

export type ReferralKind = "clinic" | "lab";

export type ReferralQuery = { serial: string; number: string; cnp: string; stencil: string };

export function getReferralEnvelope(kind: ReferralKind, q: ReferralQuery): string {
  return rpcEnvelope(VALIDATE_NAMESPACE, kind === "clinic" ? "getClinicReferral" : "getLabReferral", [
    { name: "serial", type: "string", value: q.serial.trim().toUpperCase() },
    { name: "number", type: "string", value: q.number.trim() },
    { name: "pid", type: "string", value: q.cnp.trim() },
    { name: "stencil", type: "string", value: q.stencil.trim().toUpperCase() },
  ]);
}

export type ReferralError = { code: string; type: "warning" | "error"; text: string };

export type ReferralResult =
  | {
      ok: true;
      /** found, matches what was typed, and no blocking error */
      valid: boolean;
      errors: ReferralError[];
      referral: {
        stencilNo: string;
        personPID: string;
        issueDate: string;
        ticketType: "specialist" | "lab" | "other";
        diagnostic: string | null;
        specialty: string | null;
        insuranceHouse: string | null;
        serialCode: string | null;
        serialNo: string | null;
        investigations: { no: number; code: string; quantity: number }[];
      } | null;
    }
  | { ok: false; error: "fault" | "malformed"; message: string };

export function parseGetReferralResponse(soapXml: string, q: ReferralQuery): ReferralResult {
  const soap = parseSoapResponse(soapXml);
  if (soap.kind === "fault") return { ok: false, error: "fault", message: soap.message || soap.code };
  if (soap.kind === "malformed") return { ok: false, error: "malformed", message: soap.message };
  const doc = parseXmlDocument(soap.value);
  if (!doc) return { ok: false, error: "malformed", message: "răspuns XML invalid" };

  const errors: ReferralError[] = [];
  const errList = doc.getElementsByTagNameNS(RESPONSE_NS, "error");
  for (let i = 0; i < errList.length; i++) {
    const e = errList.item(i)!;
    errors.push({
      code: e.getAttribute("code") ?? "",
      type: e.getAttribute("errorType") === "1" ? "error" : "warning",
      text: (e.textContent ?? "").trim(),
    });
  }

  const r = doc.getElementsByTagNameNS(RESPONSE_NS, "referral").item(0);
  if (!r) return { ok: true, valid: false, errors, referral: null };

  const investigations: { no: number; code: string; quantity: number }[] = [];
  const inv = r.getElementsByTagNameNS(RESPONSE_NS, "investigation");
  for (let i = 0; i < inv.length; i++) {
    const el = inv.item(i)!;
    investigations.push({
      no: Number(el.getAttribute("no")),
      code: el.getAttribute("investigation") ?? "",
      quantity: Number(el.getAttribute("quantity")),
    });
  }
  const ticket = r.getAttribute("ticketType");
  const referral = {
    stencilNo: r.getAttribute("stencilNo") ?? "",
    personPID: r.getAttribute("personPID") ?? "",
    issueDate: r.getAttribute("issueDate") ?? "",
    ticketType: (ticket === "1" ? "specialist" : ticket === "2" ? "lab" : "other") as
      | "specialist"
      | "lab"
      | "other",
    diagnostic: r.getAttribute("diagnostic") || null,
    specialty: r.getAttribute("specialty") || null,
    insuranceHouse: r.getAttribute("patientInsuranceHouse") || null,
    serialCode: r.getAttribute("serialCode") || null,
    serialNo: r.getAttribute("serialNo") || null,
    investigations,
  };
  // §4.1 "Interpreting the result": found, no blocking error, and it is the
  // referral that was asked for.
  const valid =
    !errors.some((e) => e.type === "error") &&
    referral.personPID === q.cnp.trim() &&
    referral.stencilNo.toUpperCase() === q.stencil.trim().toUpperCase();
  return { ok: true, valid, errors, referral };
}
