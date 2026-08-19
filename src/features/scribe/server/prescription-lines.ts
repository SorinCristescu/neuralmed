import "server-only";

import { sql } from "drizzle-orm";

import { resolveMedicineAt } from "@/features/medicines/server/resolve";
import type { MedicationLine } from "@/lib/ai/extraction/extract";
import type { Tier2Tx } from "@/lib/db/session";

// The row-model repository for prescription lines (W5, migration 0064).
//
// ⚠️ THE MIGRATION RULE (implementation-plan.md §3), same as W4: this module
// exists and is tested BEFORE confirm.ts switches to it, and long before
// tier2.prescriptions.lines was dropped (0065).
//
// ⚠️ WHAT THIS MODULE MUST NOT GROW. There is no `confirmLine`, no
// `confirmPrescription`, and no update path of any kind — deliberately. The
// Phase D gate is "bulk confirm structurally impossible", and the way that is
// achieved is that per-line review happens UPSTREAM (visit_note_field
// .line_statuses, guarded by checkFieldAction) and a row only ever reaches this
// table already confirmed. The moment this module gains a function that flips
// `confirmed` on existing rows, the guarantee becomes a convention again.
// The database backs the rule up: tier2.prescription_line carries the 0013
// immutability trigger, so such a function would raise rather than work.
//
// ⚠️ IT RETURNS `MedicationLine[]`, the shape every existing reader already
// consumes (the portal PDF, the assistant's clinical context, the reports
// export). The switchover then swaps a query, not a render path.

export type PrescriptionLineInput = {
  lineNo: number;
  cimCode: string | null;
  commercialName: string;
  dci: string | null;
  dose: string | null;
  frequency: string | null;
  /** Verbatim, as the physician wrote it — "7 zile", but also "la nevoie". */
  durationText: string | null;
  /** Derived from durationText, and only when it unambiguously means days. */
  durationDays: number | null;
  quantity: number | null;
  route: string | null;
  sublist: string | null;
  referencePrice: string | null;
  retailPrice: string | null;
  copayPercent: string | null;
  priceAsOf: string | null;
  confirmedAt: string;
};

// Days, and ONLY days. "7 zile" → 7; "la nevoie" → null; "1 lună" → null,
// because reading it as 1 day would be a worse record than reading it as
// nothing. duration_text stays authoritative either way — this is an index
// over it, not a replacement for it (0064, and the same rule as value_num).
const DURATION_DAYS = /^\s*(\d{1,4})\s*(zile|zi|z\.?|days?|d\.?)\s*$/i;

export function parseDurationDays(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = DURATION_DAYS.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Turn confirmed medication lines into row payloads, resolving the
 * point-in-time price and reimbursement snapshot at the VISIT date.
 *
 * The Phase D gate's second half — "price/sublist snapshots resolve at issue
 * date" — is this function. `resolveMedicineAt` is the only query allowed to
 * supply those values; reading tier1.medicines live at render time would make
 * a March prescription show July's price.
 *
 * tier1 reads only. No PHI leaves tier2.
 */
export async function buildPrescriptionRows(
  lines: (MedicationLine & { confirmedAt: string })[],
  visitDate: string,
): Promise<PrescriptionLineInput[]> {
  return Promise.all(
    lines.map(async (line, i): Promise<PrescriptionLineInput> => {
      const resolved = line.cimCode
        ? await resolveMedicineAt(line.cimCode, visitDate)
        : null;
      return {
        lineNo: i + 1,
        cimCode: line.cimCode ?? null,
        // A resolved name is the nomenclator's; an unresolved line keeps what
        // the physician confirmed. Never blank.
        commercialName: resolved?.commercialName ?? line.drug,
        dci: resolved?.dci ?? null,
        dose: line.dose,
        frequency: line.frequency,
        durationText: line.duration,
        durationDays: parseDurationDays(line.duration),
        quantity: null,
        route: null,
        sublist: resolved?.sublist ?? null,
        referencePrice: resolved?.referencePrice ?? null,
        retailPrice: resolved?.priceRetail ?? null,
        copayPercent: resolved?.copayPercent ?? null,
        priceAsOf: resolved ? resolved.asOfDate : null,
        confirmedAt: line.confirmedAt,
      };
    }),
  );
}

/**
 * Insert the lines of one prescription. Write-once: there is no upsert and no
 * ON CONFLICT clause, because a second write for the same (prescription,
 * line_no) is a bug, not an update — the UNIQUE constraint should surface it.
 */
export async function writePrescriptionLines(
  tx: Tier2Tx,
  params: {
    prescriptionId: string;
    practiceId: string;
    physicianId: string;
    patientId: string;
    confirmedBy: string;
    rows: PrescriptionLineInput[];
  },
): Promise<number> {
  for (const r of params.rows) {
    await tx.execute(sql`
      INSERT INTO tier2.prescription_line (
        prescription_id, practice_id, physician_id, patient_id, line_no,
        cim_code, commercial_name, dci,
        dose, frequency, duration_text, duration_days, quantity, route,
        sublist, reference_price, retail_price, copay_percent, price_as_of,
        confirmed_by, confirmed_at
      ) VALUES (
        ${params.prescriptionId}, ${params.practiceId}, ${params.physicianId},
        ${params.patientId}, ${r.lineNo},
        ${r.cimCode}, ${r.commercialName}, ${r.dci},
        ${r.dose}, ${r.frequency}, ${r.durationText}, ${r.durationDays},
        ${r.quantity}, ${r.route},
        ${r.sublist}, ${r.referencePrice}, ${r.retailPrice}, ${r.copayPercent},
        ${r.priceAsOf}::date,
        ${params.confirmedBy}, ${r.confirmedAt}::timestamptz
      )
    `);
  }
  return params.rows.length;
}

type LineRow = {
  prescription_id: string;
  cim_code: string | null;
  commercial_name: string;
  dci: string | null;
  dose: string | null;
  frequency: string | null;
  duration_text: string | null;
  sublist: string | null;
  reference_price: string | null;
  retail_price: string | null;
  copay_percent: string | null;
  price_as_of: string | Date | null;
};

function toMedicationLine(row: LineRow): MedicationLine {
  return {
    drug: row.commercial_name,
    dose: row.dose,
    frequency: row.frequency,
    // The verbatim text, not the derived integer — the record is what was
    // written.
    duration: row.duration_text,
    cimCode: row.cim_code,
    resolved: row.price_as_of
      ? {
          priceRetail: row.retail_price,
          sublist: row.sublist,
          referencePrice: row.reference_price,
          copayPercent: row.copay_percent,
          asOfDate: String(row.price_as_of).slice(0, 10),
        }
      : null,
  };
}

/**
 * Lines for a set of prescriptions, keyed by prescription id and ordered by
 * line_no. One query for the whole page — the readers this replaces fetched a
 * jsonb column alongside the prescription row, so an N+1 here would be a
 * regression the switchover introduced rather than removed.
 */
export async function readPrescriptionLines(
  tx: Tier2Tx,
  prescriptionIds: string[],
): Promise<Map<string, MedicationLine[]>> {
  const byPrescription = new Map<string, MedicationLine[]>();
  if (prescriptionIds.length === 0) return byPrescription;

  const rows = (await tx.execute(sql`
    SELECT prescription_id, cim_code, commercial_name, dci, dose, frequency,
           duration_text, sublist, reference_price, retail_price,
           copay_percent, price_as_of
    FROM tier2.prescription_line
    WHERE prescription_id IN (${sql.join(
      prescriptionIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})
    ORDER BY prescription_id, line_no
  `)) as unknown as LineRow[];

  for (const row of rows) {
    const list = byPrescription.get(row.prescription_id) ?? [];
    list.push(toMedicationLine(row));
    byPrescription.set(row.prescription_id, list);
  }
  return byPrescription;
}
