import "server-only";

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Outbound HTTP for Automatizări (docs/plans/automatizari.md, step 13): the
// only way a workflow reaches the internet, so a workflow (or someone who
// can edit one) cannot use NeuralMed's servers to probe its own network.
//
//   - https only, default port only;
//   - every address the host resolves to must be public: private,
//     loopback, link-local (cloud metadata), CGNAT, multicast and reserved
//     ranges are refused, IPv4 and IPv6 alike;
//   - redirects are followed by hand, at most 3, each re-checked;
//   - 10 s timeout, 1 MB response cap.
//
// The DNS answer can change between the check and the connection (DNS
// rebinding); the short TTL window is accepted for this low-volume,
// staff-only feature.

export const SAFE_FETCH_TIMEOUT_MS = 10_000;
export const SAFE_FETCH_MAX_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;

export class SafeFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafeFetchError";
  }
}

function ipv4Blocked(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast + reserved + broadcast
  );
}

/** True for any address a workflow must not reach. */
export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return ipv4Blocked(ip);
  if (kind !== 6) return true;
  const v6 = ip.toLowerCase();
  // IPv4-mapped / translated: judge the embedded IPv4.
  const mapped = v6.match(/^(?:::ffff:|::ffff:0:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Blocked(mapped[1]);
  return (
    v6 === "::" ||
    v6 === "::1" ||
    v6.startsWith("fc") ||
    v6.startsWith("fd") || // unique local
    /^fe[89ab]/.test(v6) || // link-local
    v6.startsWith("ff") || // multicast
    v6.startsWith("2001:db8") // documentation
  );
}

type Resolver = (host: string) => Promise<string[]>;
const defaultResolver: Resolver = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

/** Throws SafeFetchError when the URL may not be called. */
export async function assertSafeUrl(raw: string, resolve: Resolver = defaultResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError("Adresa nu este un URL valid.");
  }
  if (url.protocol !== "https:") throw new SafeFetchError("Sunt permise doar adrese https://.");
  if (url.port && url.port !== "443") throw new SafeFetchError("Este permis doar portul standard (443).");
  if (url.username || url.password) throw new SafeFetchError("Adresa nu poate conține utilizator sau parolă.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : await resolve(host).catch(() => []);
  if (addresses.length === 0) throw new SafeFetchError(`Domeniul ${host} nu există.`);
  if (addresses.some(isBlockedAddress)) throw new SafeFetchError(`${host} este o adresă internă; nu poate fi apelată.`);
  return url;
}

export type SafeResponse = { status: number; headers: Record<string, string>; body: string; truncated: boolean };

export async function safeFetch(
  raw: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  deps: { resolve?: Resolver; fetchFn?: typeof fetch } = {},
): Promise<SafeResponse> {
  const fetchFn = deps.fetchFn ?? fetch;
  let target = raw;
  let method = (init.method ?? "GET").toUpperCase();
  let body = init.body;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertSafeUrl(target, deps.resolve);
    const res = await fetchFn(url, {
      method,
      headers: init.headers,
      body: method === "GET" || method === "HEAD" ? undefined : body,
      redirect: "manual",
      signal: AbortSignal.timeout(SAFE_FETCH_TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      target = new URL(res.headers.get("location")!, url).toString();
      // 303 (and the historical 301/302 on POST) continue as GET.
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
        method = "GET";
        body = undefined;
      }
      continue;
    }
    return readCapped(res);
  }
  throw new SafeFetchError("Prea multe redirecționări.");
}

async function readCapped(res: Response): Promise<SafeResponse> {
  const headers = Object.fromEntries(res.headers.entries());
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > SAFE_FETCH_MAX_BYTES) {
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }
  return { status: res.status, headers, body: Buffer.concat(chunks).toString("utf8"), truncated };
}
