import { normalizeDate } from "./scd2";

// CNAS publishes ordinances as dated links on a listing page (brief §4.5).
// Discovery is pure over the HTML: extract candidate spreadsheet links and
// derive each one's validity date from the LINK TEXT / URL — never from the
// fetch date. Zero links where history had many is a failure mode
// (`discovery_empty`), not a quiet success.

export type DiscoveredLink = {
  url: string;
  label: string;
  /** Validity date stated by the ordinance link; null if none derivable. */
  validFrom: string | null;
};

const ANCHOR_RE = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
const FILE_RE = /\.(xlsx?|XLSX?)(\?|#|$)/;

/** First date found in a string: dd.mm.yyyy or yyyy-mm-dd or "1 martie 2026". */
export function extractDate(text: string): string | null {
  const dotted = text.match(/\b(\d{1,2}\.\d{1,2}\.\d{4})\b/);
  if (dotted) return normalizeDate(dotted[1]) ?? null;
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const MONTHS: Record<string, string> = {
    ianuarie: "01", februarie: "02", martie: "03", aprilie: "04",
    mai: "05", iunie: "06", iulie: "07", august: "08",
    septembrie: "09", octombrie: "10", noiembrie: "11", decembrie: "12",
  };
  const ro = text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .match(/\b(\d{1,2})\s+(ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\s+(\d{4})\b/);
  if (ro) return `${ro[3]}-${MONTHS[ro[2]]}-${ro[1].padStart(2, "0")}`;
  return null;
}

export function discoverCnasLinks(html: string, baseUrl: string): DiscoveredLink[] {
  const links: DiscoveredLink[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(ANCHOR_RE)) {
    const href = m[1];
    if (!FILE_RE.test(href)) continue;
    const label = m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    let url: string;
    try {
      url = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    links.push({ url, label, validFrom: extractDate(label) ?? extractDate(href) });
  }
  return links;
}
