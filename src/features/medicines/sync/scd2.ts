// Pure SCD2 diff (brief §2.2): versioned rows carry [valid_from, valid_to)
// half-open intervals; valid_to IS NULL = current. Given the incoming state
// and the CURRENT OPEN versions, produce the minimal set of closes/opens.
//
// Idempotency (§2.5) falls out naturally: identical values → no new version.
// A re-publication with the SAME valid_from but different values is an
// upstream correction — the open row is updated in place (the unique index
// on (key, valid_from) forbids a second version for the same day, and a
// zero-length version would be meaningless).

export type Scd2Incoming<T> = { key: string; validFrom: string; values: T };
export type Scd2Open<T> = { id: string; key: string; validFrom: string; values: T };

export type Scd2Plan<T> = {
  opens: Scd2Incoming<T>[];
  closes: { id: string; validTo: string }[];
  corrections: { id: string; values: T }[];
  unchanged: number;
};

function sameValues<T extends Record<string, unknown>>(a: T, b: T): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
}

export function diffScd2<T extends Record<string, unknown>>(
  incoming: Scd2Incoming<T>[],
  currentOpen: Scd2Open<T>[],
): Scd2Plan<T> {
  const openByKey = new Map(currentOpen.map((c) => [c.key, c]));
  const plan: Scd2Plan<T> = { opens: [], closes: [], corrections: [], unchanged: 0 };

  for (const row of incoming) {
    const open = openByKey.get(row.key);
    if (!open) {
      plan.opens.push(row);
    } else if (sameValues(open.values, row.values)) {
      plan.unchanged++;
    } else if (open.validFrom === row.validFrom) {
      plan.corrections.push({ id: open.id, values: row.values });
    } else if (row.validFrom > open.validFrom) {
      plan.closes.push({ id: open.id, validTo: row.validFrom });
      plan.opens.push(row);
    } else {
      // Incoming validity STARTS BEFORE the current open version — a
      // backdated publication. Rewriting history silently is exactly what
      // §2.2 forbids; signal it so the caller escalates.
      throw new Scd2BackdatedError(row.key, row.validFrom, open.validFrom);
    }
  }
  return plan;
}

export class Scd2BackdatedError extends Error {
  constructor(
    readonly key: string,
    readonly incomingFrom: string,
    readonly openFrom: string,
  ) {
    super(
      `Backdated version for ${key}: incoming valid_from ${incomingFrom} < open valid_from ${openFrom}`,
    );
  }
}

// ── Romanian-format normalisers (shared by canamed/cnas parsing) ──────────

/** "1.234,56" | "1234,56" | "1234.56" → "1234.56"; empty → null; junk → undefined */
export function normalizeNumber(raw: string): string | null | undefined {
  const s = raw.trim();
  if (s === "") return null;
  const cleaned = s.includes(",")
    ? s.replace(/\./g, "").replace(",", ".") // RO thousands.dot + decimal,comma
    : s;
  return /^\d+(\.\d+)?$/.test(cleaned) ? cleaned : undefined;
}

/** "dd.mm.yyyy" | "yyyy-mm-dd" → "yyyy-mm-dd"; anything else → undefined */
export function normalizeDate(raw: string): string | undefined {
  const s = raw.trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const ro = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (ro) return `${ro[3]}-${ro[2].padStart(2, "0")}-${ro[1].padStart(2, "0")}`;
  return undefined;
}
