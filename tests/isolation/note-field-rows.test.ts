import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import type { FormSchema } from "@/features/forms/schema";
import type { ExtractedField } from "@/lib/ai/extraction/extract";
import { evaluateReviewGate } from "@/features/scribe/review-gate";
import {
  readDiagnoses,
  readNoteFields,
  writeDiagnoses,
  writeNoteFields,
} from "@/features/scribe/server/note-fields";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";

// W4-b acceptance: the row model (migration 0062) holds a real draft without
// losing anything, and the safety invariants evaluate the same against it.
//
// ⚠️ THIS IS THE GATE THE PLAN DEMANDS. implementation-plan.md §3: "no storage
// change lands before the invariant guarding it has a passing test against the
// NEW shape." Nothing in production reads these tables yet; this file is what
// makes it safe to switch them over (W4-c) and, later, to drop the jsonb
// columns (W4-d).
//
// The empty database is why this matters more, not less: there is no existing
// data whose loss would be noticed, so an incomplete migration would simply
// look like it worked.

const practiceId = randomUUID();
const physicianId = randomUUID();
const patientId = randomUUID();
const templateVersionId = randomUUID();
let visitId = "";

const ctx: PracticeContext = {
  practiceId,
  memberId: physicianId,
  isAdmin: false,
  clinicalRole: "physician",
};

// A schema exercising every shape the codec must survive: free text, a
// deliberately awkward number, a checkbox, a multiselect, and both safety types.
const SCHEMA: FormSchema = {
  title: "Notă clinică",
  locale: "ro",
  fields: [
    { key: "sectiune", label: "Examen", type: "section", required: false },
    { key: "motiv", label: "Motivul prezentării", type: "textarea", required: true },
    { key: "temperatura", label: "Temperatură", type: "number", required: false, unit: "°C" },
    { key: "febra", label: "Febră", type: "checkbox", required: false },
    {
      key: "simptome",
      label: "Simptome",
      type: "multiselect",
      required: false,
      options: [
        { value: "tuse", label: "Tuse" },
        { value: "dispnee", label: "Dispnee" },
      ],
    },
    { key: "diagnostic", label: "Diagnostic", type: "text", required: true, safetyType: "icd10" },
    { key: "medicatie", label: "Medicație", type: "textarea", required: false, safetyType: "medication" },
  ],
};

const EXTRACTION: Record<string, ExtractedField> = {
  motiv: { value: "Pacientă cu durere toracică și dispnee de efort.", confidence: 0.91, evidence: "durere toracică", status: "pending" },
  // The Romanian decimal comma — the exact reason value_text stays
  // authoritative and value_num is only derived.
  temperatura: { value: "38,4", confidence: 0.88, evidence: "treizeci și opt patru", status: "pending" },
  febra: { value: true, confidence: 0.95, evidence: "are febră", status: "pending" },
  simptome: { value: ["tuse", "dispnee"], confidence: 0.7, evidence: "tuse și dispnee", status: "pending" },
  // ICD-10 arrives as AI SEARCH TERMS, never codes (extract.ts:110-122).
  diagnostic: { value: ["hipertensiune", "angina"], confidence: 0.6, evidence: "tensiune mare", status: "pending" },
  medicatie: {
    value: [
      { drug: "Amoxicilină", dose: "500 mg", frequency: "3x/zi", duration: "7 zile" },
      { drug: "Paracetamol", dose: "1 g", frequency: "la nevoie", duration: null },
    ],
    confidence: 0.82,
    evidence: "amoxicilină cinci sute",
    status: "pending",
  },
};

describe("W4 row model — a real draft survives, and the invariants still hold", () => {
  beforeAll(async () => {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${practiceId}, ${"org_w4_" + practiceId.slice(0, 8)}, 'Cabinet W4', 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
    await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${patientId}, 'Pacient W4', ${practiceId})
      `);
      const rows = (await tx.execute(sql`
        INSERT INTO tier2.visits
          (practice_id, physician_id, patient_id, note_template_version_id, status)
        VALUES (${practiceId}, ${physicianId}, ${patientId}, ${templateVersionId}, 'draft_ready')
        RETURNING id
      `)) as unknown as { id: string }[];
      visitId = rows[0].id;
    });
  });

  it("writes one row per non-section field, and skips the section", async () => {
    const written = await runWithPracticeContext(ctx, (tx) =>
      writeNoteFields(tx, {
        visitId,
        practiceId,
        physicianId,
        schema: SCHEMA,
        fields: EXTRACTION,
      }),
    );
    // Six value-bearing fields; "sectiune" is layout and carries none.
    expect(written).toBe(6);

    const rows = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        SELECT field_key FROM tier2.visit_note_field WHERE visit_id = ${visitId}
      `)) as unknown as { field_key: string }[],
    );
    expect(rows.map((r) => r.field_key).sort()).toEqual([
      "diagnostic", "febra", "medicatie", "motiv", "simptome", "temperatura",
    ]);
  });

  it("round-trips every value shape without loss", async () => {
    const read = await runWithPracticeContext(ctx, (tx) => readNoteFields(tx, visitId));

    expect(read.motiv.value).toBe(EXTRACTION.motiv.value);
    expect(read.febra.value).toBe(true);
    expect(read.simptome.value).toEqual(["tuse", "dispnee"]);
    expect(read.diagnostic.value).toEqual(["hipertensiune", "angina"]);
    expect(read.medicatie.value).toEqual(EXTRACTION.medicatie.value);

    // The decimal comma survives exactly as typed — the record is the text.
    expect(read.temperatura.value).toBe("38,4");
  });

  it("keeps value_num queryable beside the authoritative text", async () => {
    // The reason for normalising at all: a vitals trend is a query. But the
    // record is value_text, and decodeValue never reads value_num.
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        SELECT value_text, value_num FROM tier2.visit_note_field
        WHERE visit_id = ${visitId} AND field_key = 'temperatura'
      `)) as unknown as { value_text: string; value_num: string }[],
    );
    expect(row.value_text).toBe("38,4");
    expect(Number(row.value_num)).toBe(38.4);
  });

  it("preserves confidence and evidence — the grounding the review pane needs", async () => {
    const read = await runWithPracticeContext(ctx, (tx) => readNoteFields(tx, visitId));
    expect(read.motiv.confidence).toBeCloseTo(0.91, 3);
    expect(read.motiv.evidence).toBe("durere toracică");
    // Below the 0.6 low-confidence threshold the review pane marks on.
    expect(read.simptome.confidence).toBeCloseTo(0.7, 3);
  });

  it("evaluates the review gate identically against rows (FR-012)", async () => {
    const read = await runWithPracticeContext(ctx, (tx) => readNoteFields(tx, visitId));
    const gate = evaluateReviewGate(SCHEMA, read);

    // Two required fields still pending, and two medication lines unconfirmed.
    expect(gate.ok).toBe(false);
    expect(gate.requiredUnresolved.map((f) => f.key).sort()).toEqual([
      "diagnostic",
      "motiv",
    ]);
    expect(gate.pendingMedicationLines).toBe(2);
  });

  it("a pipeline replay does NOT reset review a physician has already done", async () => {
    // The dangerous case: extraction re-runs (a retry, a re-dispatch) after the
    // physician has confirmed fields. Overwriting status here would silently
    // un-review a note — so the upsert is guarded on status = 'pending'.
    await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        UPDATE tier2.visit_note_field
        SET status = 'confirmed', confirmed_by = ${physicianId}, confirmed_at = NOW()
        WHERE visit_id = ${visitId} AND field_key = 'motiv'
      `);
    });

    await runWithPracticeContext(ctx, (tx) =>
      writeNoteFields(tx, {
        visitId,
        practiceId,
        physicianId,
        schema: SCHEMA,
        fields: { ...EXTRACTION, motiv: { ...EXTRACTION.motiv, value: "ALTCEVA" } },
      }),
    );

    const read = await runWithPracticeContext(ctx, (tx) => readNoteFields(tx, visitId));
    expect(read.motiv.status).toBe("confirmed");
    expect(read.motiv.value, "a replay must not overwrite a confirmed value").toBe(
      EXTRACTION.motiv.value,
    );
    // A still-pending field DOES take the fresh extraction.
    expect(read.simptome.status).toBe("pending");
  });

  it("stores diagnoses as rows with rank, and refuses a second principal", async () => {
    await runWithPracticeContext(ctx, (tx) =>
      writeDiagnoses(tx, {
        visitId,
        practiceId,
        selections: [
          { code: "I10", label: "Hipertensiune esențială (primară)" },
          { code: "I20", label: "Angina pectorală" },
        ],
      }),
    );

    const dx = await runWithPracticeContext(ctx, (tx) => readDiagnoses(tx, visitId));
    expect(dx).toEqual([
      { code: "I10", label: "Hipertensiune esențială (primară)", rank: "principal" },
      { code: "I20", label: "Angina pectorală", rank: "secondary" },
    ]);

    // A note with two principals is not richer, it is ambiguous — and CNAS
    // reporting has to pick one. The partial unique index makes it impossible.
    await expect(
      runWithPracticeContext(ctx, async (tx) => {
        await tx.execute(sql`
          UPDATE tier2.visit_diagnosis SET rank = 'principal'
          WHERE visit_id = ${visitId} AND icd10_code = 'I20'
        `);
      }),
    ).rejects.toThrow();
  });

  it("scopes note fields to the physician, not just the practice", async () => {
    // A draft under review belongs to the physician conducting the visit —
    // the same boundary tier2.visits holds.
    const otherPhysician: PracticeContext = { ...ctx, memberId: randomUUID() };
    const seen = await runWithPracticeContext(otherPhysician, (tx) =>
      readNoteFields(tx, visitId),
    );
    expect(Object.keys(seen)).toHaveLength(0);
  });

  it("does not leak note fields to another practice", async () => {
    const other: PracticeContext = {
      practiceId: randomUUID(),
      memberId: physicianId,
      isAdmin: false,
      clinicalRole: "physician",
    };
    const seen = await runWithPracticeContext(other, (tx) => readNoteFields(tx, visitId));
    expect(Object.keys(seen)).toHaveLength(0);
  });
});
