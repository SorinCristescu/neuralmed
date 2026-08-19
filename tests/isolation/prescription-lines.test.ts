import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  buildPrescriptionRows,
  parseDurationDays,
  readPrescriptionLines,
  writePrescriptionLines,
} from "@/features/scribe/server/prescription-lines";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";

// W5-b acceptance: the row model (migration 0064) holds a real prescription
// without losing anything, and the Phase D gate is enforced BY THE DATABASE.
//
// ⚠️ THIS IS THE GATE THE PLAN DEMANDS. implementation-plan.md:181 names this
// package's central risk in one sentence: "a per-row `confirmed` column makes
// bulk confirmation *easier* to write accidentally than the current jsonb
// guard does". The guards therefore had to be RE-EXPRESSED against rows, not
// ported — and this file is what proves they were.
//
// The three bulk-confirm attacks below are the point of the file. Each is a
// statement a tired developer could plausibly write; each must raise.

const practiceId = randomUUID();
const physicianId = randomUUID();
const otherPhysicianId = randomUUID();
const patientId = randomUUID();
const templateVersionId = randomUUID();
let visitId = "";
let noteId = "";
let prescriptionId = "";

const ctx: PracticeContext = {
  practiceId,
  memberId: physicianId,
  isAdmin: false,
  clinicalRole: "physician",
};

const CONFIRMED_AT = "2026-03-15T10:30:00.000Z";
const VISIT_DATE = "2026-03-15";

// Postgres error text rides on the WRAPPED error's cause chain — drizzle's own
// message is only "Failed query: ...". Same helper as scribe-confirm.test.ts:270.
async function errorTextOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (err) {
    let out = "";
    let cur: unknown = err;
    while (cur instanceof Error) {
      out += ` ${cur.message}`;
      cur = cur.cause;
    }
    return out;
  }
  return "";
}

describe("W5 prescription rows — the Phase D gate, enforced by the database", () => {
  beforeAll(async () => {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${practiceId}, ${"org_w5_" + practiceId.slice(0, 8)}, 'Cabinet W5', 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
    await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${patientId}, 'Pacient W5', ${practiceId})
      `);
      const visits = (await tx.execute(sql`
        INSERT INTO tier2.visits
          (practice_id, physician_id, patient_id, note_template_version_id, status)
        VALUES (${practiceId}, ${physicianId}, ${patientId}, ${templateVersionId}, 'confirmed')
        RETURNING id
      `)) as unknown as { id: string }[];
      visitId = visits[0].id;

      const notes = (await tx.execute(sql`
        INSERT INTO tier2.notes
          (visit_id, practice_id, physician_id, patient_id, template_version_id,
           fields, icd10_codes, confirmed_by)
        VALUES (${visitId}, ${practiceId}, ${physicianId}, ${patientId},
                ${templateVersionId}, '{}'::jsonb, '{}', ${physicianId})
        RETURNING id
      `)) as unknown as { id: string }[];
      noteId = notes[0].id;

      const rx = (await tx.execute(sql`
        INSERT INTO tier2.prescriptions
          (note_id, visit_id, practice_id, physician_id, patient_id, kind, issued_at)
        VALUES (${noteId}, ${visitId}, ${practiceId}, ${physicianId}, ${patientId},
                'simple', NOW())
        RETURNING id
      `)) as unknown as { id: string }[];
      prescriptionId = rx[0].id;
    });
  });

  // -------------------------------------------------------------------------
  // The round trip
  // -------------------------------------------------------------------------

  it("writes one row per line and round-trips the shape every reader consumes", async () => {
    const rows = await buildPrescriptionRows(
      [
        {
          drug: "Amoxicilină",
          dose: "500 mg",
          frequency: "3x/zi",
          duration: "7 zile",
          confirmedAt: CONFIRMED_AT,
        },
        {
          drug: "Paracetamol",
          dose: "1 g",
          frequency: "la nevoie",
          duration: null,
          confirmedAt: CONFIRMED_AT,
        },
      ],
      VISIT_DATE,
    );

    const written = await runWithPracticeContext(ctx, (tx) =>
      writePrescriptionLines(tx, {
        prescriptionId,
        practiceId,
        physicianId,
        patientId,
        confirmedBy: physicianId,
        rows,
      }),
    );
    expect(written).toBe(2);

    const read = await runWithPracticeContext(ctx, (tx) =>
      readPrescriptionLines(tx, [prescriptionId]),
    );
    const lines = read.get(prescriptionId) ?? [];
    expect(lines).toHaveLength(2);
    // Ordered by line_no — a prescription is a numbered document, not a set.
    expect(lines[0].drug).toBe("Amoxicilină");
    expect(lines[1].drug).toBe("Paracetamol");
    expect(lines[0].dose).toBe("500 mg");
    expect(lines[0].frequency).toBe("3x/zi");
    // The VERBATIM duration survives, which is the whole reason duration_text
    // exists beside duration_days (0064).
    expect(lines[0].duration).toBe("7 zile");
    expect(lines[1].duration).toBeNull();
  });

  it("keeps duration_days queryable beside the authoritative text", async () => {
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        SELECT duration_text, duration_days FROM tier2.prescription_line
        WHERE prescription_id = ${prescriptionId} AND line_no = 1
      `)) as unknown as { duration_text: string; duration_days: number }[],
    );
    expect(row.duration_text).toBe("7 zile");
    expect(row.duration_days).toBe(7);
  });

  it("refuses to guess a duration it cannot read as days", () => {
    // A wrong duration_days is a worse record than an absent one: "1 lună"
    // read as 1 day is a clinically different prescription.
    expect(parseDurationDays("7 zile")).toBe(7);
    expect(parseDurationDays("10 days")).toBe(10);
    expect(parseDurationDays("1 lună")).toBeNull();
    expect(parseDurationDays("la nevoie")).toBeNull();
    expect(parseDurationDays("până la dispariția simptomelor")).toBeNull();
    expect(parseDurationDays(null)).toBeNull();
    expect(parseDurationDays("0 zile")).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 🔴 The Phase D gate — three bulk-confirm attacks, all of which must raise
  // -------------------------------------------------------------------------

  it("ATTACK 1 — the one-line bulk confirm raises instead of confirming", async () => {
    // The exact statement implementation-plan.md:181 warns about. Under the
    // spec's `confirmed boolean DEFAULT false` model this would succeed and
    // silently confirm every line of the prescription at once.
    const text = await errorTextOf(() =>
      runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          UPDATE tier2.prescription_line SET confirmed = true
          WHERE prescription_id = ${prescriptionId}
        `),
      ),
    );
    expect(text).toMatch(/immutable/i);
  });

  it("ATTACK 2 — an unconfirmed line cannot be inserted at all", async () => {
    // Not "is rejected by a guard" — is not REPRESENTABLE. confirmed_by and
    // confirmed_at are NOT NULL, so there is no draft state to bulk-flip.
    const text = await errorTextOf(() =>
      runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          INSERT INTO tier2.prescription_line
            (prescription_id, practice_id, physician_id, patient_id, line_no,
             commercial_name, confirmed, confirmed_by, confirmed_at)
          VALUES (${prescriptionId}, ${practiceId}, ${physicianId}, ${patientId}, 90,
                  'Nedeclarat', false, ${physicianId}, NOW())
        `),
      ),
    );
    expect(text).toMatch(/prescription_line_is_confirmed/i);
  });

  it("ATTACK 3 — a line with no confirming physician cannot be inserted", async () => {
    const text = await errorTextOf(() =>
      runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          INSERT INTO tier2.prescription_line
            (prescription_id, practice_id, physician_id, patient_id, line_no,
             commercial_name)
          VALUES (${prescriptionId}, ${practiceId}, ${physicianId}, ${patientId}, 91,
                  'Nedeclarat')
        `),
      ),
    );
    expect(text).toMatch(/null value|not-null|confirmed_by/i);
  });

  it("a signed line cannot be edited or deleted either", async () => {
    // The same trigger, for the same reason as tier2.notes: a correction
    // issues a new prescription, it does not rewrite an old one.
    const updateText = await errorTextOf(() =>
      runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          UPDATE tier2.prescription_line SET dose = '1 g'
          WHERE prescription_id = ${prescriptionId} AND line_no = 1
        `),
      ),
    );
    expect(updateText).toMatch(/immutable/i);

    const deleteText = await errorTextOf(() =>
      runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          DELETE FROM tier2.prescription_line WHERE prescription_id = ${prescriptionId}
        `),
      ),
    );
    expect(deleteText).toMatch(/immutable/i);
  });

  // -------------------------------------------------------------------------
  // The gate's second half: reproducibility
  // -------------------------------------------------------------------------

  it("snapshots price and sublist AT THE VISIT DATE, not at read time", async () => {
    const cim = "W5" + randomUUID().slice(0, 10);
    await db1.execute(sql`
      INSERT INTO tier1.medicines (cim_code, commercial_name, dci, active)
      VALUES (${cim}, 'Testomicină 500mg', 'Testomicinum', true)
    `);
    // Two price rows: the one in force in March, and a later one. A
    // prescription issued in March must resolve March's.
    await db1.execute(sql`
      INSERT INTO tier1.medicine_prices (cim_code, price_retail, valid_from, valid_to)
      VALUES (${cim}, 12.5000, '2026-01-01', '2026-06-01'),
             (${cim}, 99.9900, '2026-06-01', NULL)
    `);
    await db1.execute(sql`
      INSERT INTO tier1.medicine_reimbursement
        (cim_code, sublist, reference_price, copay_percent, valid_from, valid_to)
      VALUES (${cim}, 'C1', 10.0000, 20.00, '2026-01-01', NULL)
    `);

    const [row] = await buildPrescriptionRows(
      [{ drug: "orice", dose: null, frequency: null, duration: null, cimCode: cim, confirmedAt: CONFIRMED_AT }],
      VISIT_DATE,
    );
    // The nomenclator's name wins over whatever the client sent.
    expect(row.commercialName).toBe("Testomicină 500mg");
    expect(row.dci).toBe("Testomicinum");
    expect(Number(row.retailPrice)).toBe(12.5);
    expect(row.sublist).toBe("C1");
    expect(Number(row.referencePrice)).toBe(10);
    expect(row.priceAsOf).toBe(VISIT_DATE);

    await runWithPracticeContext(ctx, (tx) =>
      writePrescriptionLines(tx, {
        prescriptionId,
        practiceId,
        physicianId,
        patientId,
        confirmedBy: physicianId,
        rows: [{ ...row, lineNo: 3 }],
      }),
    );

    const read = await runWithPracticeContext(ctx, (tx) =>
      readPrescriptionLines(tx, [prescriptionId]),
    );
    const line = (read.get(prescriptionId) ?? [])[2];
    // Read back a snapshot, never a live lookup — the June price must not leak
    // into a March prescription.
    expect(Number(line.resolved?.priceRetail)).toBe(12.5);
    expect(line.resolved?.asOfDate).toBe(VISIT_DATE);
  });

  // -------------------------------------------------------------------------
  // Tenant and physician isolation
  // -------------------------------------------------------------------------

  it("another physician in the same practice cannot read the lines", async () => {
    // Prescription lines inherit the prescription's PHYSICIAN scoping: a
    // signed prescription is the issuing physician's document (0013 pattern).
    const rows = await runWithPracticeContext(
      { ...ctx, memberId: otherPhysicianId },
      async (tx) =>
        (await tx.execute(sql`
          SELECT id FROM tier2.prescription_line WHERE prescription_id = ${prescriptionId}
        `)) as unknown as { id: string }[],
    );
    expect(rows).toHaveLength(0);
  });

  it("another practice cannot read the lines", async () => {
    const otherPractice = randomUUID();
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${otherPractice}, ${"org_w5b_" + otherPractice.slice(0, 8)}, 'Alt cabinet', 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
    const rows = await runWithPracticeContext(
      { ...ctx, practiceId: otherPractice },
      async (tx) =>
        (await tx.execute(sql`
          SELECT id FROM tier2.prescription_line WHERE prescription_id = ${prescriptionId}
        `)) as unknown as { id: string }[],
    );
    expect(rows).toHaveLength(0);
  });

  it("a line cannot be attached to another physician's prescription", async () => {
    // The composite FK (prescription_id, practice_id, physician_id) is what
    // makes this a schema error rather than an RLS one — the row is refused
    // even before visibility is considered.
    const text = await errorTextOf(() =>
      runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          INSERT INTO tier2.prescription_line
            (prescription_id, practice_id, physician_id, patient_id, line_no,
             commercial_name, confirmed_by, confirmed_at)
          VALUES (${prescriptionId}, ${practiceId}, ${otherPhysicianId}, ${patientId}, 92,
                  'Furat', ${otherPhysicianId}, NOW())
        `),
      ),
    );
    expect(text).toMatch(/foreign key|violates|policy/i);
  });

  // -------------------------------------------------------------------------
  // investigation_order — RLS only; no writer ships in W5 (see 0064)
  // -------------------------------------------------------------------------

  it("an investigation order is practice-scoped, and needs a visible patient", async () => {
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        INSERT INTO tier2.investigation_order
          (visit_id, practice_id, physician_id, patient_id, imaging_code, urgency)
        VALUES (${visitId}, ${practiceId}, ${physicianId}, ${patientId}, 'RX-TORACE', 'urgent')
      `),
    );

    // Practice-scoped, not physician-scoped: the front desk books the
    // investigation the physician ordered, so restricting reads to the
    // ordering physician would break the workflow the order exists to start.
    const mine = await runWithPracticeContext(
      { ...ctx, memberId: otherPhysicianId },
      async (tx) =>
        (await tx.execute(sql`
          SELECT id FROM tier2.investigation_order WHERE visit_id = ${visitId}
        `)) as unknown as { id: string }[],
    );
    expect(mine).toHaveLength(1);

    const otherPractice = randomUUID();
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${otherPractice}, ${"org_w5c_" + otherPractice.slice(0, 8)}, 'Al treilea', 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
    const theirs = await runWithPracticeContext(
      { ...ctx, practiceId: otherPractice },
      async (tx) =>
        (await tx.execute(sql`
          SELECT id FROM tier2.investigation_order WHERE visit_id = ${visitId}
        `)) as unknown as { id: string }[],
    );
    expect(theirs).toHaveLength(0);
  });
});
