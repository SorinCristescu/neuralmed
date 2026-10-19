import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";

import { escapeXml } from "../../src/lib/cnas/soap";

// Fake CNAS (SIUI) for local end-to-end tests. NEVER deploy this.
//
// Behaves like the real services as far as docs/cnas-pias-integration.md
// describes them: mTLS (a client certificate is required), HTTP Basic with
// CUI_CODCAS + licence key, the OSCP_RESPONSE session header from
// /OCSP/validator, SOAPAction "", and rpc/encoded responses carrying the
// result XML as an escaped string.
//
// Test data rules:
//   getInsured: CNP whose last digit is even → insured; odd → not insured;
//               a CNP ending in 0 → SOAP fault.
//   getClinicReferral / getLabReferral: series "CJCAS" → found, else errors.
//
// Run: node --import tsx services/cnas-mock/server.ts
//   env: PORT (default 8443), CNAS_MOCK_USER (default 12345678_CJ),
//        CNAS_MOCK_LICENCE (default TEST1-LICEN-CEKEY-0000)
// Prints the CA path to give the agent as NM_AGENT_DEV_CA.

const port = Number(process.env.PORT ?? 8443);
const user = process.env.CNAS_MOCK_USER ?? "12345678_CJ";
const licence = process.env.CNAS_MOCK_LICENCE ?? "TEST1-LICEN-CEKEY-0000";

const dir = mkdtempSync(join(tmpdir(), "cnas-mock-"));
const run = (args: string[]) => execFileSync("openssl", args, { stdio: "ignore" });
run(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/CN=CNAS Mock CA",
  "-keyout", join(dir, "ca.key"), "-out", join(dir, "ca.pem")]);
run(["req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost",
  "-keyout", join(dir, "server.key"), "-out", join(dir, "server.csr")]);
writeFileSync(join(dir, "ext.cnf"), "subjectAltName=DNS:localhost,IP:127.0.0.1\n");
run(["x509", "-req", "-in", join(dir, "server.csr"), "-CA", join(dir, "ca.pem"), "-CAkey", join(dir, "ca.key"),
  "-CAcreateserial", "-days", "30", "-extfile", join(dir, "ext.cnf"), "-out", join(dir, "server.pem")]);

const tokens = new Set<string>();
const log = (msg: string) => console.log(`[cnas-mock] ${msg}`);

function basicOk(req: IncomingMessage): boolean {
  const h = req.headers.authorization ?? "";
  if (!h.startsWith("Basic ")) return false;
  return Buffer.from(h.slice(6), "base64").toString("utf8") === `${user}:${licence}`;
}

function soap(op: string, inner: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ` +
    `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soapenv:Body>` +
    `<ns1:${op}Response xmlns:ns1="urn:mock"><${op}Return xsi:type="xsd:string">${escapeXml(inner)}</${op}Return>` +
    `</ns1:${op}Response></soapenv:Body></soapenv:Envelope>`
  );
}

function fault(message: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">` +
    `<soapenv:Body><soapenv:Fault><faultcode>soapenv:Server.userException</faultcode>` +
    `<faultstring>${escapeXml(message)}</faultstring></soapenv:Fault></soapenv:Body></soapenv:Envelope>`
  );
}

const part = (xml: string, name: string) => new RegExp(`<${name}[^>]*>([^<]*)</${name}>`).exec(xml)?.[1] ?? "";

function insured(cnp: string): string {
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

function referral(body: string): string {
  const serial = part(body, "serial");
  const cnp = part(body, "pid");
  const stencil = part(body, "stencil");
  if (serial !== "CJCAS") {
    return (
      `<response xmlns="http://www.cnas.ro/siui/2.0" responseDate="2026-10-19T10:00:00">` +
      `<errors><error code="E_BILET" errorType="1">Bilet de trimitere inexistent</error></errors></response>`
    );
  }
  return (
    `<response xmlns="http://www.cnas.ro/siui/2.0" responseDate="2026-10-19T10:00:00">` +
    `<referral stencilNo="${stencil}" personPID="${cnp}" patientInsuranceHouse="CJ" serialCode="CJCAS" ` +
    `serialNo="${part(body, "number")}" issueDate="2026-10-10" ticketType="1" diagnostic="I10" specialty="CARDIOLOGIE"/></response>`
  );
}

function send(res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "text/xml; charset=utf-8", ...headers });
  res.end(body);
}

const server = createServer(
  {
    key: readFileSync(join(dir, "server.key")),
    cert: readFileSync(join(dir, "server.pem")),
    requestCert: true,
    // Any client certificate is accepted; its absence is not.
    rejectUnauthorized: false,
  },
  (req, res) => {
    const peer = (req.socket as TLSSocket).getPeerCertificate();
    if (!peer || !peer.subject) return send(res, 401, "client certificate required");
    log(`${req.method} ${req.url?.split("?")[0]} HTTP/${req.httpVersion} cert=${peer.subject.CN}`);
    if (!basicOk(req)) return send(res, 401, "", { "WWW-Authenticate": 'Basic realm="SIUI"' });

    if (req.method === "GET" && req.url?.startsWith("/OCSP/validator")) {
      const token = randomBytes(16).toString("hex");
      tokens.add(token);
      return send(res, 200, "", { OSCP_RESPONSE: token });
    }
    if (req.method !== "POST") return send(res, 404, "");
    if (!tokens.has(String(req.headers["oscp_response"] ?? ""))) return send(res, 401, "session expired");
    if (req.headers.soapaction !== '""' && req.headers.soapaction !== "") return send(res, 400, "SOAPAction");

    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/svapntws/services/SiuiInsuredWS" && body.includes("getInsured")) {
        const cnp = part(body, "pid");
        if (cnp.endsWith("0")) return send(res, 500, fault("java.lang.Exception: Eroare simulată"));
        return send(res, 200, soap("getInsured", insured(cnp)));
      }
      if (req.url === "/svapntws/services/SiuiValidateWS") {
        const op = body.includes("getLabReferral") ? "getLabReferral" : "getClinicReferral";
        return send(res, 200, soap(op, referral(body)));
      }
      send(res, 404, "");
    });
  },
);

server.listen(port, "127.0.0.1", () => {
  log(`listening on https://127.0.0.1:${port}`);
  log(`CA for the agent: NM_AGENT_DEV_CA=${join(dir, "ca.pem")}`);
  log(`Basic user ${user}, licence ${licence}`);
});
