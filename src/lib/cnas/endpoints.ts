// CNAS endpoints (docs/cnas-pias-integration.md §1.1–1.2).
//
// Test paths are ASSUMED to mirror production (§1.1, §9 Q14); confirm with the
// first ?wsdl call once test credentials exist. Port 444 is for AlfaSign and
// CertDigital certificates, 443 for everyone else, on test and prod alike.

export type CnasEnvironment = "test" | "prod";
export type CnasService = "SiuiWS" | "SiuiInsuredWS" | "SiuiValidateWS" | "EPrescriptionWS";

const HOSTS: Record<CnasEnvironment, { siui: string; sipe: string }> = {
  prod: { siui: "www.siui.ro", sipe: "sipe.siui.ro" },
  test: { siui: "testsiui.siui.ro", sipe: "testsipe.siui.ro" },
};

/** Port from the physician's certificate provider (signing_credential.provider). */
export function portForProvider(provider: string): 443 | 444 {
  return provider === "alfasign" || provider === "certdigital" ? 444 : 443;
}

/**
 * Local end-to-end testing against services/cnas-mock: CNAS_DEV_BASE_URL
 * (e.g. https://127.0.0.1:8443) replaces every CNAS host. Ignored in
 * production builds, so it can never redirect real calls.
 */
function devBase(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  const v = process.env.CNAS_DEV_BASE_URL?.replace(/\/+$/, "");
  return v && /^https:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(v) ? v : null;
}

function origin(host: string, port: 443 | 444): string {
  const dev = devBase();
  if (dev) return dev;
  return port === 443 ? `https://${host}` : `https://${host}:444`;
}

export function serviceUrl(env: CnasEnvironment, service: CnasService, port: 443 | 444): string {
  const host = service === "EPrescriptionWS" ? HOSTS[env].sipe : HOSTS[env].siui;
  return `${origin(host, port)}/svapntws/services/${service}`;
}

/**
 * The session-token validator. The CNAS sample uses the SIUI host for SIPE
 * calls too (§2.3); the test URL is ASSUMED (§1.1).
 */
export function ocspUrl(env: CnasEnvironment, port: 443 | 444): string {
  return `${origin(HOSTS[env].siui, port)}/OCSP/validator`;
}

/** HTTP Basic user: provider code (CUI) + "_" + CAS code (§2). */
export function cnasUsername(cui: string, casCode: string): string {
  return `${cui.replace(/^RO/i, "").trim()}_${casCode.trim().toUpperCase()}`;
}
