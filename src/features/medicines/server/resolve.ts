import "server-only";

import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";

// Point-in-time resolution (brief §3, invariant §2.2): a prescription issued
// in March resolves March's price and reimbursement, never "current value".
// This is THE query prescriptions and billing must use.

export type ResolvedMedicine = {
  cimCode: string;
  commercialName: string;
  // The active substance. Carried here so a prescription line can snapshot it
  // at issue time (W5) without a second lookup — a historical prescription
  // must stay readable after the product is renamed or withdrawn.
  dci: string | null;
  priceRetail: string | null;
  sublist: string | null;
  referencePrice: string | null;
  copayPercent: string | null;
  asOfDate: string; // ISO date the values were resolved at
};

export async function resolveMedicineAt(
  cimCode: string,
  date: string, // ISO date (yyyy-mm-dd)
): Promise<ResolvedMedicine | null> {
  const rows = await db1.execute(sql`
    SELECT m.cim_code, m.commercial_name, m.dci, p.price_retail,
           r.sublist, r.reference_price, r.copay_percent
    FROM tier1.medicines m
    LEFT JOIN tier1.medicine_prices p
      ON p.cim_code = m.cim_code
     AND ${date}::date >= p.valid_from
     AND (${date}::date < p.valid_to OR p.valid_to IS NULL)
    LEFT JOIN tier1.medicine_reimbursement r
      ON r.cim_code = m.cim_code
     AND ${date}::date >= r.valid_from
     AND (${date}::date < r.valid_to OR r.valid_to IS NULL)
    WHERE m.cim_code = ${cimCode}
    LIMIT 1
  `);
  const row = (
    rows as unknown as {
      cim_code: string;
      commercial_name: string;
      dci: string | null;
      price_retail: string | null;
      sublist: string | null;
      reference_price: string | null;
      copay_percent: string | null;
    }[]
  )[0];
  if (!row) return null;
  return {
    cimCode: row.cim_code,
    commercialName: row.commercial_name,
    dci: row.dci,
    priceRetail: row.price_retail,
    sublist: row.sublist,
    referencePrice: row.reference_price,
    copayPercent: row.copay_percent,
    asOfDate: date,
  };
}

// Existence check for a picked CIM (the review + confirm write-time guard,
// §6). Returns canonical names so a stored line never trusts client text.
export async function lookupMedicine(
  cimCode: string,
): Promise<{ cimCode: string; commercialName: string; dci: string | null } | null> {
  const rows = await db1.execute(sql`
    SELECT cim_code, commercial_name, dci
    FROM tier1.medicines
    WHERE cim_code = ${cimCode} AND active = true
    LIMIT 1
  `);
  const row = (rows as unknown as {
    cim_code: string;
    commercial_name: string;
    dci: string | null;
  }[])[0];
  return row
    ? { cimCode: row.cim_code, commercialName: row.commercial_name, dci: row.dci }
    : null;
}
