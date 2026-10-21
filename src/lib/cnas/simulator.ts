import { escapeXml } from "./soap";

// CNAS simulator (docs/plans/cabinet-demo.md §Step 6). One source of truth
// for the fake CNAS behaviour, used by:
//   - the demo deployment, which answers CNAS calls in-process (no clinic
//     program, no token), and
//   - services/cnas-mock, the HTTPS fake used in local end-to-end tests.
//
// It produces the same SOAP shapes CNAS does (rpc/encoded, result XML as an
// escaped string), so the real parsers in src/lib/cnas run on its output.
//
// Rules:
//   getInsured            CNP last digit even → insured (with category,
//                         state and CID); odd → not insured; 0 → SOAP fault
//   get*Referral          series "CJCAS" → found, echoing what was asked;
//                         any other series → error "Bilet inexistent"

export type SimulatedResponse = { httpStatus: number; body: string };

const part = (xml: string, name: string) =>
  new RegExp(`<${name}[^>]*>([^<]*)</${name}>`).exec(xml)?.[1] ?? "";

function soapReturn(op: string, inner: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ` +
    `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soapenv:Body>` +
    `<ns1:${op}Response xmlns:ns1="urn:cnas-simulator"><${op}Return xsi:type="xsd:string">${escapeXml(inner)}</${op}Return>` +
    `</ns1:${op}Response></soapenv:Body></soapenv:Envelope>`
  );
}

function soapFault(message: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">` +
    `<soapenv:Body><soapenv:Fault><faultcode>soapenv:Server.userException</faultcode>` +
    `<faultstring>${escapeXml(message)}</faultstring></soapenv:Fault></soapenv:Body></soapenv:Envelope>`
  );
}

export function insuredXml(cnp: string): string {
  const last = Number(cnp.at(-1));
  if (last % 2 === 0) {
    return (
      `<insuredResponse xmlns="http://www.cnas.ro/siui/2.0"><insured pid="${cnp}" cid="12345678901234567890" state="1">` +
      `<categories><category code="ANGAJAT" validFrom="2026-01-01" validTo="2026-12-31"/></categories>` +
      `<states><state code="ASIGURAT" validFrom="2026-01-01"/></states></insured></insuredResponse>`
    );
  }
  return `<insuredResponse xmlns="http://www.cnas.ro/siui/2.0"><insured pid="${cnp}" state="2"/></insuredResponse>`;
}

export function referralXml(q: { serial: string; number: string; cnp: string; stencil: string }): string {
  if (q.serial !== "CJCAS") {
    return (
      `<response xmlns="http://www.cnas.ro/siui/2.0" responseDate="2026-10-19T10:00:00">` +
      `<errors><error code="E_BILET" errorType="1">Bilet de trimitere inexistent</error></errors></response>`
    );
  }
  return (
    `<response xmlns="http://www.cnas.ro/siui/2.0" responseDate="2026-10-19T10:00:00">` +
    `<referral stencilNo="${escapeXml(q.stencil)}" personPID="${escapeXml(q.cnp)}" patientInsuranceHouse="CJ" ` +
    `serialCode="CJCAS" serialNo="${escapeXml(q.number)}" issueDate="2026-10-10" ticketType="1" ` +
    `diagnostic="I10" specialty="CARDIOLOGIE"/></response>`
  );
}

/** Answer one SOAP envelope the way the simulated CNAS would. */
export function simulateCnas(envelope: string): SimulatedResponse {
  if (envelope.includes("getInsured")) {
    const cnp = part(envelope, "pid");
    if (cnp.endsWith("0")) return { httpStatus: 500, body: soapFault("java.lang.Exception: Eroare simulată CNAS") };
    return { httpStatus: 200, body: soapReturn("getInsured", insuredXml(cnp)) };
  }
  const op = envelope.includes("getLabReferral")
    ? "getLabReferral"
    : envelope.includes("getClinicReferral")
      ? "getClinicReferral"
      : null;
  if (op) {
    return {
      httpStatus: 200,
      body: soapReturn(
        op,
        referralXml({
          serial: part(envelope, "serial"),
          number: part(envelope, "number"),
          cnp: part(envelope, "pid"),
          stencil: part(envelope, "stencil"),
        }),
      ),
    };
  }
  return { httpStatus: 500, body: soapFault("Operație necunoscută în simulator") };
}
