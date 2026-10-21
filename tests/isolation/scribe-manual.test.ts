import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";
import {
  getManualFormForContext,
  manualNoteForContext,
} from "@/features/scribe/server/manual";

// TASK-044 (FR-015, CI-blocking against the live DB): the manual fallback
// writes an immutable note from a validated hand-filled form, refuses to
// overwrite an existing note, and is physician-scoped — through the REAL
// access path.

const SCHEMA = {
  title: "Notă manuală test",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motiv", type: "text", required: true },
    { key: "observatii", label: "Observații", type: "textarea", required: false },
  ],
};

const CODED_SCHEMA = {
  title: "Notă manuală codificată",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motiv", type: "text", required: true },
    { key: "diagnostic", label: "Diagnostic", type: "text", required: true, safetyType: "icd10" },
    { key: "tratament", label: "Tratament", type: "textarea", required: false, safetyType: "medication" },
  ],
};

async function seedVisit(
  status: string,
  schema: object = SCHEMA,
): Promise<{
  ctx: PracticeContext;
  visitId: string;
  practiceId: string;
}> {
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_man_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Manual",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const [template] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "clinical_note",
      name: "Notă manuală test",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [version] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: template.id, version: 1, schema })
    .returning({ id: formTemplateVersions.id });

  const physicianId = randomUUID();
  const patientId = randomUUID();
  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };
  const visitId = await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, 'Pacient Manual', ${practice.id})
    `);
    const rows = (await tx.execute(sql`
      insert into tier2.visits
        (practice_id, physician_id, patient_id, note_template_version_id, status)
      values (${practice.id}, ${physicianId}, ${patientId}, ${version.id}, ${status})
      returning id
    `)) as unknown as { id: string }[];
    return rows[0].id;
  });
  return { ctx, visitId, practiceId: practice.id };
}

// Fixture medicine for an empty nomenclator (CI). Removed afterwards so the
// medicines sync tests never see it.
const FIXTURE_CIM = "W99SCRIBEMANUAL";
afterAll(async () => {
  // The confirmed line also counted it and put it on the practice formulary.
  await db1.execute(sql`DELETE FROM tier1.practice_formulary WHERE cim_code = ${FIXTURE_CIM}`);
  await db1.execute(sql`DELETE FROM tier1.medicine_prescription_stats WHERE cim_code = ${FIXTURE_CIM}`);
  await db1.execute(sql`DELETE FROM tier1.medicines WHERE cim_code = ${FIXTURE_CIM}`);
});

describe("scribe manual note", () => {
  it("writes an immutable note from a valid form and flips status to manual", async () => {
    const { ctx, visitId } = await seedVisit("ended");
    const result = await manualNoteForContext(ctx, {
      visitId,
      fields: { motiv: "palpitații", observatii: "" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    await runWithPracticeContext(ctx, async (tx) => {
      const [note] = (await tx.execute(sql`
        select fields from tier2.notes where visit_id = ${visitId}
      `)) as unknown as { fields: Record<string, unknown> }[];
      expect(note.fields.motiv).toBe("palpitații");
      expect("observatii" in note.fields).toBe(false); // empty stripped

      const [visit] = (await tx.execute(sql`
        select status from tier2.visits where id = ${visitId}
      `)) as unknown as { status: string }[];
      expect(visit.status).toBe("manual");
    });

    // Immutable, like every note.
    await expect(
      runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`update tier2.notes set fields = '{}'::jsonb where visit_id = ${visitId}`),
      ),
    ).rejects.toThrow();
  });

  it("rejects a form missing a required field", async () => {
    const { ctx, visitId } = await seedVisit("ended");
    const result = await manualNoteForContext(ctx, {
      visitId,
      fields: { motiv: "", observatii: "ceva" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION");
  });

  it("refuses to overwrite a visit that already has a note", async () => {
    const { ctx, visitId } = await seedVisit("ended");
    expect(
      (await manualNoteForContext(ctx, { visitId, fields: { motiv: "a", observatii: "" } })).ok,
    ).toBe(true);

    const again = await manualNoteForContext(ctx, {
      visitId,
      fields: { motiv: "b", observatii: "" },
    });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("CONFLICT");
  });

  it("getManualForm returns the schema, then the saved note read-only", async () => {
    const { ctx, visitId } = await seedVisit("in_progress");
    const before = await getManualFormForContext(ctx, { visitId });
    expect(before.ok && before.data.note).toBeNull();
    expect(before.ok && before.data.schema.fields.length).toBe(2);

    await manualNoteForContext(ctx, { visitId, fields: { motiv: "x", observatii: "" } });
    const after = await getManualFormForContext(ctx, { visitId });
    expect(after.ok && after.data.note?.fields.motiv).toBe("x");
  });

  it("refuses when an AI draft is in review (would orphan it)", async () => {
    const { ctx, visitId } = await seedVisit("draft_ready");
    const result = await manualNoteForContext(ctx, {
      visitId,
      fields: { motiv: "x", observatii: "" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("CONFLICT");

    // The visit stays in review — nothing was written or flipped.
    await runWithPracticeContext(ctx, async (tx) => {
      const [v] = (await tx.execute(sql`
        select status from tier2.visits where id = ${visitId}
      `)) as unknown as { status: string }[];
      expect(v.status).toBe("draft_ready");
      const notes = (await tx.execute(sql`
        select id from tier2.notes where visit_id = ${visitId}
      `)) as unknown as { id: string }[];
      expect(notes.length).toBe(0);
    });
  });

  it("another physician cannot write a manual note", async () => {
    const { visitId, practiceId } = await seedVisit("ended");
    const stranger: PracticeContext = {
      practiceId,
      memberId: randomUUID(),
      isAdmin: false,
      clinicalRole: "physician",
    };
    const result = await manualNoteForContext(stranger, {
      visitId,
      fields: { motiv: "x" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GONE");
  });

  it("codes ICD-10 and medication picker values like an AI-confirmed note", async () => {
    const [icd] = (await db1.execute(sql`
      select code, label_ro from tier1.icd10_codes limit 1
    `)) as unknown as { code: string; label_ro: string }[];
    // Medicines are reference data loaded by the ANMDMR sync, not by the
    // migrations: on CI's empty database this test brings its own.
    let [med] = (await db1.execute(sql`
      select cim_code, commercial_name from tier1.medicines where active = true limit 1
    `)) as unknown as { cim_code: string; commercial_name: string }[];
    if (!med) {
      [med] = (await db1.execute(sql`
        insert into tier1.medicines (cim_code, commercial_name, dci, active)
        values (${FIXTURE_CIM}, 'Preparat test scribe-manual', 'TESTUM', true)
        on conflict (cim_code) do update set active = true
        returning cim_code, commercial_name
      `)) as unknown as { cim_code: string; commercial_name: string }[];
    }

    const { ctx, visitId } = await seedVisit("in_progress", CODED_SCHEMA);
    const result = await manualNoteForContext(ctx, {
      visitId,
      fields: {
        motiv: "dispnee",
        // Client labels are ignored — the official one is stored.
        diagnostic: [{ code: icd.code, name: "etichetă falsă" }],
        tratament: [
          { drug: "x", dose: "5 mg", frequency: "1/zi", duration: "30 zile", cimCode: med.cim_code },
          { drug: "Preparat magistral", dose: null, frequency: null, duration: null, cimCode: null },
        ],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    await runWithPracticeContext(ctx, async (tx) => {
      const [note] = (await tx.execute(sql`
        select fields, icd10_codes from tier2.notes where visit_id = ${visitId}
      `)) as unknown as {
        fields: { diagnostic: { code: string; name: string }[]; tratament: { drug: string }[] };
        icd10_codes: string[];
      }[];
      expect(note.icd10_codes).toEqual([icd.code]);
      expect(note.fields.diagnostic).toEqual([{ code: icd.code, name: icd.label_ro }]);
      // The CIM-bound line takes the nomenclator's name, not the client's.
      expect(note.fields.tratament[0].drug).toBe(med.commercial_name);

      const dx = (await tx.execute(sql`
        select icd10_code as code from tier2.visit_diagnosis where visit_id = ${visitId}
      `)) as unknown as { code: string }[];
      expect(dx.map((d) => d.code)).toEqual([icd.code]);

      const lines = (await tx.execute(sql`
        select pl.cim_code, pl.commercial_name
        from tier2.prescription_line pl
        join tier2.prescriptions p on p.id = pl.prescription_id
        where p.visit_id = ${visitId}
        order by pl.line_no
      `)) as unknown as { cim_code: string | null; commercial_name: string }[];
      expect(lines.map((l) => l.cim_code)).toEqual([med.cim_code, null]);

      const [visit] = (await tx.execute(sql`
        select status, ended_at from tier2.visits where id = ${visitId}
      `)) as unknown as { status: string; ended_at: string | null }[];
      expect(visit.status).toBe("manual");
      expect(visit.ended_at).not.toBeNull();
    });
  });

  it("rejects a code that is not in the ICD-10 nomenclature", async () => {
    const { ctx, visitId } = await seedVisit("in_progress", CODED_SCHEMA);
    const result = await manualNoteForContext(ctx, {
      visitId,
      fields: { motiv: "x", diagnostic: [{ code: "ZZZ.99", name: "inventat" }] },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION");
  });

  it("rejects a required coded field left empty, and free text in it", async () => {
    const { ctx, visitId } = await seedVisit("in_progress", CODED_SCHEMA);
    const empty = await manualNoteForContext(ctx, {
      visitId,
      fields: { motiv: "x", diagnostic: [] },
    });
    expect(empty.ok).toBe(false);
    const text = await manualNoteForContext(ctx, {
      visitId,
      fields: { motiv: "x", diagnostic: "hipertensiune" },
    });
    expect(text.ok).toBe(false);
    if (!text.ok) expect(text.error.code).toBe("VALIDATION");
  });
});
