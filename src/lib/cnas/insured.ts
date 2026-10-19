import { parseSoapResponse, parseXmlDocument, rpcEnvelope } from "./soap";

// Insured status: SiuiInsuredWS.getInsured(pid, requestDate)
// (docs/cnas-pias-integration.md §3; xsd/validare/GetInsuredResponse.xsd).

export const INSURED_NAMESPACE = "http://webservices.utils.svapnt.siveco.ro";
const RESPONSE_NS = "http://www.cnas.ro/siui/2.0";

/** requestDate = the date being checked (today or the date of service). */
export function getInsuredEnvelope(cnp: string, requestDate: Date): string {
  return rpcEnvelope(INSURED_NAMESPACE, "getInsured", [
    { name: "pid", type: "string", value: cnp },
    { name: "requestDate", type: "dateTime", value: requestDate.toISOString() },
  ]);
}

export const INSURED_STATES = {
  "-1": "error",
  "0": "unknown_person",
  "1": "insured",
  "2": "not_insured",
  "3": "deceased",
} as const;

export type InsuredStatus = (typeof INSURED_STATES)[keyof typeof INSURED_STATES];

export type CodedPeriod = { code: string; validFrom: string | null; validTo: string | null };

export type InsuredResult =
  | {
      ok: true;
      status: InsuredStatus;
      cid: string | null;
      categories: CodedPeriod[];
      states: CodedPeriod[];
    }
  | { ok: false; error: "fault" | "malformed"; message: string };

function periods(parent: Element | undefined, child: string): CodedPeriod[] {
  if (!parent) return [];
  const out: CodedPeriod[] = [];
  const list = parent.getElementsByTagNameNS(RESPONSE_NS, child);
  for (let i = 0; i < list.length; i++) {
    const el = list.item(i)!;
    out.push({
      code: el.getAttribute("code") ?? "",
      validFrom: el.getAttribute("validFrom") || null,
      validTo: el.getAttribute("validTo") || null,
    });
  }
  return out;
}

/** The SOAP response body of getInsured → a typed result. */
export function parseGetInsuredResponse(soapXml: string): InsuredResult {
  const soap = parseSoapResponse(soapXml);
  if (soap.kind === "fault") return { ok: false, error: "fault", message: soap.message || soap.code };
  if (soap.kind === "malformed") return { ok: false, error: "malformed", message: soap.message };
  const doc = parseXmlDocument(soap.value);
  const insured = doc?.getElementsByTagNameNS(RESPONSE_NS, "insured").item(0);
  if (!insured) return { ok: false, error: "malformed", message: "lipsește elementul insured" };
  const state = insured.getAttribute("state") ?? "";
  if (!(state in INSURED_STATES)) {
    return { ok: false, error: "malformed", message: `stare necunoscută: ${state}` };
  }
  const cid = insured.getAttribute("cid");
  return {
    ok: true,
    status: INSURED_STATES[state as keyof typeof INSURED_STATES],
    cid: cid && /^\d{20}$/.test(cid) ? cid : null,
    categories: periods(insured.getElementsByTagNameNS(RESPONSE_NS, "categories").item(0) ?? undefined, "category"),
    states: periods(insured.getElementsByTagNameNS(RESPONSE_NS, "states").item(0) ?? undefined, "state"),
  };
}
