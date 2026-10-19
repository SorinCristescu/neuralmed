import { DOMParser } from "@xmldom/xmldom";

// SOAP 1.1 for the CNAS Axis 1.3 services (docs/cnas-pias-integration.md §1.3).
// Insured, Validate and EPrescription are rpc/encoded: the body wrapper is the
// operation in the binding namespace, parts are unqualified children typed
// with xsi:type, and XML payloads travel as escaped strings.

export type RpcPart = { name: string; type: "string" | "dateTime"; value: string };

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function rpcEnvelope(namespace: string, operation: string, parts: RpcPart[]): string {
  const body = parts
    .map((p) => {
      const type = p.type === "string" ? "soapenc:string" : "xsd:dateTime";
      return `<${p.name} xsi:type="${type}">${escapeXml(p.value)}</${p.name}>`;
    })
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"` +
    ` xmlns:xsd="http://www.w3.org/2001/XMLSchema"` +
    ` xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"` +
    ` xmlns:soapenc="http://schemas.xmlsoap.org/soap/encoding/">` +
    `<soapenv:Body>` +
    `<ns1:${operation} xmlns:ns1="${namespace}"` +
    ` soapenv:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
    body +
    `</ns1:${operation}>` +
    `</soapenv:Body></soapenv:Envelope>`
  );
}

const SOAP_ENV = "http://schemas.xmlsoap.org/soap/envelope/";

export type SoapOutcome =
  | { kind: "return"; value: string }
  | { kind: "fault"; code: string; message: string }
  | { kind: "malformed"; message: string };

/** Parse a SOAP response: the single return string, or the Fault. */
export function parseSoapResponse(xml: string): SoapOutcome {
  const errors: string[] = [];
  const doc = new DOMParser({
    errorHandler: {
      warning: () => undefined,
      error: (msg: string) => errors.push(msg),
      fatalError: (msg: string) => errors.push(msg),
    },
  }).parseFromString(xml, "text/xml");
  if (errors.length || !doc?.documentElement) {
    return { kind: "malformed", message: "răspuns XML invalid" };
  }
  const bodies = doc.getElementsByTagNameNS(SOAP_ENV, "Body");
  const body = bodies.item(0);
  if (!body) return { kind: "malformed", message: "lipsește soapenv:Body" };
  const first = firstElement(body);
  if (!first) return { kind: "malformed", message: "corp SOAP gol" };
  if (first.namespaceURI === SOAP_ENV && first.localName === "Fault") {
    return {
      kind: "fault",
      code: childText(first, "faultcode") ?? "",
      message: childText(first, "faultstring") ?? "",
    };
  }
  const ret = firstElement(first);
  if (!ret) return { kind: "malformed", message: "răspuns fără valoare" };
  return { kind: "return", value: ret.textContent ?? "" };
}

type El = { firstChild: unknown; nextSibling: unknown };

function firstElement(node: El): Element | null {
  let n = node.firstChild as (Node & El) | null;
  while (n && n.nodeType !== 1) n = n.nextSibling as (Node & El) | null;
  return n as Element | null;
}

function childText(el: Element, local: string): string | null {
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && ((n as Element).localName ?? (n as Element).nodeName) === local) {
      return n.textContent;
    }
  }
  return null;
}

/** Parse an embedded XML document (the return string). */
export function parseXmlDocument(xml: string): Document | null {
  const errors: string[] = [];
  const doc = new DOMParser({
    errorHandler: {
      warning: () => undefined,
      error: (msg: string) => errors.push(msg),
      fatalError: (msg: string) => errors.push(msg),
    },
  }).parseFromString(xml, "text/xml");
  return errors.length || !doc?.documentElement ? null : (doc as unknown as Document);
}
