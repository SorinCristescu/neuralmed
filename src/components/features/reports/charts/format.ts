export type Bucket = "day" | "week" | "month";

const MONTHS = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "nov", "dec"];

// Axis tick for a bucket key ('YYYY-MM-DD' or 'YYYY-MM-01').
export function tickLabel(date: string, bucket: Bucket): string {
  const [y, m, d] = date.split("-");
  const mon = MONTHS[Number(m) - 1] ?? m;
  if (bucket === "month") return `${mon} ${y.slice(2)}`;
  return `${Number(d)} ${mon}`;
}

export function tooltipLabel(date: string, bucket: Bucket): string {
  const [y, m, d] = date.split("-");
  const mon = MONTHS[Number(m) - 1] ?? m;
  if (bucket === "month") return `${mon} ${y}`;
  if (bucket === "week") return `săpt. din ${Number(d)} ${mon} ${y}`;
  return `${Number(d)} ${mon} ${y}`;
}

export const ron = (cents: number) =>
  `${(cents / 100).toLocaleString("ro-RO", { maximumFractionDigits: 0 })} RON`;

export const int = (n: number) => n.toLocaleString("ro-RO");

// Fill missing buckets with zeros so areas don't bridge gaps.
export function fillGaps<T extends { date: string }>(
  points: T[],
  bucket: Bucket,
  fromIso: string,
  toIso: string,
  zero: Omit<T, "date">,
): T[] {
  const byDate = new Map(points.map((p) => [p.date, p]));
  const out: T[] = [];
  const cur = new Date(fromIso);
  const end = new Date(toIso);
  if (bucket === "month") cur.setUTCDate(1);
  if (bucket === "week") {
    // Postgres date_trunc('week') = Monday.
    const dow = (cur.getUTCDay() + 6) % 7;
    cur.setUTCDate(cur.getUTCDate() - dow);
  }
  cur.setUTCHours(0, 0, 0, 0);
  while (cur <= end) {
    const key = cur.toISOString().slice(0, 10);
    out.push(byDate.get(key) ?? ({ date: key, ...zero } as T));
    if (bucket === "month") cur.setUTCMonth(cur.getUTCMonth() + 1);
    else cur.setUTCDate(cur.getUTCDate() + (bucket === "week" ? 7 : 1));
  }
  return out;
}
