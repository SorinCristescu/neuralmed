import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { confirmNoteForContext } from "@/features/scribe/server/confirm";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";

// Phase E gate (brief §3, §12-E): a confirmed prescription line bound to the
// nomenclator stores its cim_code AND the point-in-time price/reimbursement
// snapshot resolved AT THE VISIT DATE — so the record stays reproducible even
// as versions change later. Per-line confirmation stays mandatory.

const RUN = randomUUID().slice(0, 8);
const CIM = `RXSNAP${RUN}`;
const MARCH = "2026-03-15";

const SCHEMA = {
  title: "Notă rețetă",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motiv", type: "text", required: true },
    {
      key: "tratament",
      label: "Tratament",
      type: "textarea",
      required: false,
      safetyType: "medication",
    },
  ],
};

async function seedNomenclator(): Promise<void> {
  await db1.execute(sql`
    INSERT INTO tier1.medicines (cim_code, commercial_name, dci, concentration, pharm_form, active)
    VALUES (${CIM}, ${"Testolol " + RUN}, 'testololum', '50 mg', 'comprimate', true)
  `);
  // March price 10.50 (closed July), July price 12.00 (current).
  await db1.execute(sql`
    INSERT INTO tier1.medicine_prices (cim_code, price_retail, valid_from, valid_to)
    VALUES (${CIM}, 10.5000, '2026-03-01', '2026-07-01'),
           (${CIM}, 12.0000, '2026-07-01', NULL)
  `);
  // March reimbursement sublist B/50% (closed July), July C1/20% (current).
  await db1.execute(sql`
    INSERT INTO tier1.medicine_reimbursement (cim_code, sublist, reference_price, copay_percent, valid_from, valid_to)
    VALUES (${CIM}, 'B', 8.0000, 50.00, '2026-03-01', '2026-07-01'),
           (${CIM}, 'C1', 7.0000, 20.00, '2026-07-01', NULL)
  `);
}

async function seedMarchVisit(): Promise<{ ctx: PracticeContext; visitId: string }> {
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_rx_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Rețetă",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const [template] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "clinical_note",
      name: "Notă rețetă",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [version] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: template.id, version: 1, schema: SCHEMA })
    .returning({ id: formTemplateVersions.id });

  const physicianId = randomUUID();
  const patientId = randomUUID();
  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };

  const fields = {
    motiv: { value: "hipertensiune", confidence: 0.9, evidence: null, status: "confirmed" },
    tratament: {
      value: [
        { drug: `Testolol ${RUN}`, dose: "50 mg", frequency: "1x/zi", duration: null, cimCode: CIM },
      ],
      confidence: 0.9,
      evidence: null,
      status: "confirmed",
      lineStatuses: ["confirmed"],
    },
  };

  const visitId = await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, 'Pacient Rețetă', ${practice.id})
    `);
    const rows = (await tx.execute(sql`
      insert into tier2.visits
        (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${physicianId}, ${patientId}, ${version.id}, 'draft_ready', ${MARCH + "T10:00:00Z"})
      returning id
    `)) as unknown as { id: string }[];
    const visit = rows[0].id;
    await tx.execute(sql`
      insert into tier2.transcripts (visit_id, practice_id, physician_id, raw_text, redacted_text)
      values (${visit}, ${practice.id}, ${physicianId}, 'brut', 'redactat')
    `);
    await tx.execute(sql`
      insert into tier2.note_drafts (visit_id, practice_id, physician_id, fields)
      values (${visit}, ${practice.id}, ${physicianId}, ${JSON.stringify(fields)}::jsonb)
    `);
    return visit;
  });
  return { ctx, visitId };
}

afterAll(async () => {
  await db1.execute(sql`DELETE FROM tier1.medicine_prices WHERE cim_code = ${CIM}`);
  await db1.execute(sql`DELETE FROM tier1.medicine_reimbursement WHERE cim_code = ${CIM}`);
  await db1.execute(sql`DELETE FROM tier1.medicine_prescription_stats WHERE cim_code = ${CIM}`);
  // Confirm now bumps the formulary (§7.4) — clear the FK before the medicine.
  await db1.execute(sql`DELETE FROM tier1.practice_formulary WHERE cim_code = ${CIM}`);
  await db1.execute(sql`DELETE FROM tier1.medicines WHERE cim_code = ${CIM}`);
});

describe("prescription snapshot at visit date", () => {
  it("stores cim_code + the March-resolved price/reimbursement snapshot (§3)", async () => {
    await seedNomenclator();
    const { ctx, visitId } = await seedMarchVisit();

    const result = await confirmNoteForContext(ctx, { visitId });
    expect(result.ok).toBe(true);

    const lines = await runWithPracticeContext(ctx, async (tx) => {
      const rows = (await tx.execute(sql`
        select lines from tier2.prescriptions
        where note_id = (select id from tier2.notes where visit_id = ${visitId})
      `)) as unknown as { lines: unknown[] }[];
      return rows[0].lines as {
        drug: string;
        cimCode: string | null;
        resolved: {
          priceRetail: string | null;
          sublist: string | null;
          referencePrice: string | null;
          copayPercent: string | null;
          asOfDate: string;
        } | null;
      }[];
    });

    expect(lines).toHaveLength(1);
    expect(lines[0].cimCode).toBe(CIM);
    // Resolved AS OF the March visit date — the March versions, not July's.
    expect(lines[0].resolved).toMatchObject({
      priceRetail: "10.5000",
      sublist: "B",
      referencePrice: "8.0000",
      copayPercent: "50.00",
      asOfDate: MARCH,
    });
  });

  it("records the prescribed CIM in the anonymous tier1 aggregate (§11)", async () => {
    const rows = await db1.execute(
      sql`SELECT coalesce(sum(count),0)::int AS n FROM tier1.medicine_prescription_stats WHERE cim_code = ${CIM}`,
    );
    expect((rows as unknown as { n: number }[])[0].n).toBeGreaterThanOrEqual(1);
  });
});
