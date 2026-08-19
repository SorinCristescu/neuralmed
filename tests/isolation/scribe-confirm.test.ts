import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { writeNoteFields } from "@/features/scribe/server/note-fields";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";
import {
  amendNoteForContext,
  confirmNoteForContext,
} from "@/features/scribe/server/confirm";
import { reviewFieldForContext } from "@/features/scribe/server/review";

// TASK-042 (FR-014 + Law 95/2006 immutability, CI-blocking against the live
// DB): the confirm gate, the immutable note + prescriptions write, the stored
// edit distance, and the append-only amendment path — through the REAL access
// path (audited RLS transactions).

const SCHEMA = {
  title: "Notă test confirmare",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motiv", type: "text", required: true },
    {
      key: "diagnostic",
      label: "Diagnostic",
      type: "text",
      required: true,
      safetyType: "icd10",
    },
    {
      key: "tratament",
      label: "Tratament",
      type: "textarea",
      required: false,
      safetyType: "medication",
    },
    // Optional, left UNREVIEWED (pending) below — must never reach the note.
    { key: "observatii", label: "Observații", type: "textarea", required: false },
    // Optional ICD-10, REJECTED below — its codes must never reach the note.
    {
      key: "diagnostic_secundar",
      label: "Diagnostic secundar",
      type: "text",
      required: false,
      safetyType: "icd10",
    },
  ],
};

// A fully review-complete draft: motiv confirmed, diagnostic coded, meds with
// one confirmed + one edited + one rejected line.
const READY_FIELDS = {
  motiv: {
    value: "palpitații",
    confidence: 0.9,
    evidence: "se prezintă pentru palpitații",
    status: "confirmed",
  },
  diagnostic: {
    value: [{ code: "I48.0", name: "Fibrilație atrială paroxistică" }],
    confidence: 0.8,
    evidence: null,
    status: "edited",
    aiValue: ["fibrilație atrială"],
  },
  tratament: {
    value: [
      { drug: "Metoprolol", dose: "50 mg", frequency: "2x/zi", duration: null },
      { drug: "Apixaban", dose: "5 mg", frequency: "2x/zi", duration: null },
      { drug: "Aspenter", dose: "75 mg", frequency: "1x/zi", duration: null },
    ],
    confidence: 0.85,
    evidence: null,
    status: "edited",
    aiValue: [
      { drug: "Metoprolol", dose: "50 mg", frequency: "2x/zi", duration: null },
      { drug: "Apixaban", dose: "5 mg", frequency: "2x/zi", duration: null },
    ],
    lineStatuses: ["confirmed", "edited", "rejected"],
  },
  // Unreviewed AI text — the physician never touched it. It must NOT be
  // baked into the immutable note, nor counted in the FR-014 metric.
  observatii: {
    value: "text generat de AI, nerevizuit",
    confidence: 0.4,
    evidence: null,
    status: "pending",
  },
  // A coded diagnosis the physician then REJECTED — its codes must not be
  // signed into the note (the reject wins over the earlier selection).
  diagnostic_secundar: {
    value: [{ code: "E11.9", name: "Diabet zaharat tip 2" }],
    confidence: 0.6,
    evidence: null,
    status: "rejected",
    aiValue: ["diabet"],
  },
};

async function seedVisit(
  fields: unknown,
): Promise<{ ctx: PracticeContext; visitId: string; practiceId: string }> {
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_conf_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Confirm Test",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const practiceId = practice.id;
  const [template] = await db1
    .insert(formTemplates)
    .values({
      practiceId,
      kind: "clinical_note",
      name: "Notă test confirmare",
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
    practiceId,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };

  const visitId = await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, 'Pacient Confirm', ${practiceId})
    `);
    const rows = (await tx.execute(sql`
      insert into tier2.visits
        (practice_id, physician_id, patient_id, note_template_version_id, status)
      values (${practiceId}, ${physicianId}, ${patientId}, ${version.id}, 'draft_ready')
      returning id
    `)) as unknown as { id: string }[];
    const visit = rows[0].id;
    await tx.execute(sql`
      insert into tier2.transcripts
        (visit_id, practice_id, physician_id, raw_text, redacted_text)
      values (${visit}, ${practiceId}, ${physicianId}, 'brut', 'redactat')
    `);
    await tx.execute(sql`
      insert into tier2.note_drafts
        (visit_id, practice_id, physician_id)
      values (${visit}, ${practiceId}, ${physicianId})
    `);
    // W4-c: field VALUES live in tier2.visit_note_field, not in
    // note_drafts.fields. Seeding through the repository is also what the
    // pipeline does, so the fixture exercises the real write path.
    await writeNoteFields(tx, {
      visitId: visit,
      practiceId,
      physicianId,
      schema: SCHEMA as never,
      fields: fields as never,
    });
    return visit;
  });

  return { ctx, visitId, practiceId };
}

describe("scribe confirm (immutable notes, prescriptions, edit distance)", () => {
  it("gate: a pending required field blocks confirmation", async () => {
    const pending = {
      ...READY_FIELDS,
      motiv: { ...READY_FIELDS.motiv, status: "pending" },
    };
    const { ctx, visitId } = await seedVisit(pending);
    const result = await confirmNoteForContext(ctx, { visitId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION");
  });

  it("gate: a pending medication line blocks confirmation", async () => {
    const pendingLine = {
      ...READY_FIELDS,
      tratament: {
        ...READY_FIELDS.tratament,
        lineStatuses: ["confirmed", "pending", "rejected"],
      },
    };
    const { ctx, visitId } = await seedVisit(pendingLine);
    const result = await confirmNoteForContext(ctx, { visitId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION");
  });

  it("confirms → immutable note + prescriptions + edit distance + status flip", async () => {
    const { ctx, visitId } = await seedVisit(READY_FIELDS);
    const result = await confirmNoteForContext(ctx, { visitId });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const noteId = result.noteId;

    await runWithPracticeContext(ctx, async (tx) => {
      const [note] = (await tx.execute(sql`
        select id, fields, icd10_codes, confirmed_by
        from tier2.notes where visit_id = ${visitId}
      `)) as unknown as {
        id: string;
        fields: Record<string, unknown>;
        icd10_codes: string[];
        confirmed_by: string;
      }[];
      expect(note.id).toBe(noteId);
      // Confirmed values only; the rejected 3rd med line is dropped.
      expect(note.fields.motiv).toBe("palpitații");
      expect((note.fields.tratament as unknown[]).length).toBe(2);
      // Only the confirmed diagnosis; the rejected secondary code is dropped.
      expect(note.icd10_codes).toEqual(["I48.0"]);
      expect(note.confirmed_by).toBe(ctx.memberId);
      // Neither the unreviewed optional field nor the rejected diagnosis
      // reaches the immutable note.
      expect("observatii" in note.fields).toBe(false);
      expect("diagnostic_secundar" in note.fields).toBe(false);

      // W5-c: the lines are ROWS now (tier2.prescription_line). The property
      // this asserts is unchanged — every line carries its OWN confirmation,
      // which is what FR-012 means — but it moved from a per-line `confirmedAt`
      // key in the jsonb to a NOT NULL confirmed_at column, where the database
      // enforces it instead of the writer remembering to set it.
      const rxLines = (await tx.execute(sql`
        select pl.commercial_name, pl.confirmed, pl.confirmed_by, pl.confirmed_at
        from tier2.prescriptions p
        join tier2.prescription_line pl on pl.prescription_id = p.id
        where p.note_id = ${noteId}
        order by pl.line_no
      `)) as unknown as {
        commercial_name: string;
        confirmed: boolean;
        confirmed_by: string;
        confirmed_at: string | Date;
      }[];
      expect(rxLines.length).toBe(2); // rejected line excluded
      expect(rxLines.every((l) => l.confirmed)).toBe(true);
      expect(rxLines.every((l) => l.confirmed_by === ctx.memberId)).toBe(true);
      expect(
        rxLines.every((l) => !Number.isNaN(new Date(l.confirmed_at).getTime())),
      ).toBe(true);

      const [draft] = (await tx.execute(sql`
        select edit_distance, status from tier2.visits v
        join tier2.note_drafts d on d.visit_id = v.id
        where v.id = ${visitId}
      `)) as unknown as {
        edit_distance: {
          fields: Record<string, unknown>;
          aggregate: { distance: number; aiLength: number };
        };
        status: string;
      }[];
      expect(draft.status).toBe("confirmed");
      expect(draft.edit_distance.aggregate.aiLength).toBeGreaterThan(0);
      // motiv unedited (0) + tratament kept==ai (0) + diagnostic coded (>0)
      expect(draft.edit_distance.aggregate.distance).toBeGreaterThan(0);
      // The unreviewed field is not scored (would inflate the FR-014 metric).
      expect("observatii" in draft.edit_distance.fields).toBe(false);
    });
  });

  it("the confirmed note is immutable — UPDATE and DELETE raise", async () => {
    const { ctx, visitId } = await seedVisit(READY_FIELDS);
    const result = await confirmNoteForContext(ctx, { visitId });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // The immutability trigger's message rides on the wrapped error's cause.
    const errorText = (err: unknown): string => {
      let out = "";
      let cur: unknown = err;
      while (cur instanceof Error) {
        out += ` ${cur.message}`;
        cur = cur.cause;
      }
      return out;
    };

    let updateErr: unknown;
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          update tier2.notes set fields = '{}'::jsonb where visit_id = ${visitId}
        `),
      );
    } catch (e) {
      updateErr = e;
    }
    expect(updateErr).toBeDefined();
    expect(errorText(updateErr)).toMatch(/immutable/i);

    let deleteErr: unknown;
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`delete from tier2.notes where visit_id = ${visitId}`),
      );
    } catch (e) {
      deleteErr = e;
    }
    expect(deleteErr).toBeDefined();
    expect(errorText(deleteErr)).toMatch(/immutable/i);
  });

  it("re-confirming a confirmed visit conflicts", async () => {
    const { ctx, visitId } = await seedVisit(READY_FIELDS);
    expect((await confirmNoteForContext(ctx, { visitId })).ok).toBe(true);
    const again = await confirmNoteForContext(ctx, { visitId });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("CONFLICT");
  });

  it("amendment appends a superseding row; the note stays unchanged", async () => {
    const { ctx, visitId } = await seedVisit(READY_FIELDS);
    const confirmed = await confirmNoteForContext(ctx, { visitId });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;

    const amend = await amendNoteForContext(ctx, {
      visitId,
      fields: { motiv: "palpitații și dispnee de efort" },
      icd10Codes: [],
      reason: "Corecție motiv după recitirea transcrierii.",
    });
    expect(amend.ok).toBe(true);
    if (!amend.ok) return;
    expect(amend.supersedesNoteId).toBe(confirmed.noteId);

    await runWithPracticeContext(ctx, async (tx) => {
      const [am] = (await tx.execute(sql`
        select supersedes_note_id, reason, fields
        from tier2.note_amendments where visit_id = ${visitId}
      `)) as unknown as {
        supersedes_note_id: string;
        reason: string;
        fields: Record<string, unknown>;
      }[];
      expect(am.supersedes_note_id).toBe(confirmed.noteId);
      expect(am.fields.motiv).toBe("palpitații și dispnee de efort");

      // Original note untouched.
      const [note] = (await tx.execute(sql`
        select fields from tier2.notes where id = ${confirmed.noteId}
      `)) as unknown as { fields: Record<string, unknown> }[];
      expect(note.fields.motiv).toBe("palpitații");
    });
  });

  it("amendment refuses unknown fields and off-nomenclature codes", async () => {
    const { ctx, visitId } = await seedVisit(READY_FIELDS);
    expect((await confirmNoteForContext(ctx, { visitId })).ok).toBe(true);

    const unknownField = await amendNoteForContext(ctx, {
      visitId,
      fields: { nu_exista: "x" },
      icd10Codes: [],
      reason: "motiv valid",
    });
    expect(unknownField.ok).toBe(false);

    const junkCode = await amendNoteForContext(ctx, {
      visitId,
      fields: { motiv: "corectat" },
      icd10Codes: ["ZZ999"],
      reason: "motiv valid",
    });
    expect(junkCode.ok).toBe(false);
  });

  it("a per-field edit after confirmation is rejected — the draft is frozen", async () => {
    const { ctx, visitId } = await seedVisit(READY_FIELDS);
    expect((await confirmNoteForContext(ctx, { visitId })).ok).toBe(true);

    const edit = await reviewFieldForContext(ctx, {
      visitId,
      fieldKey: "motiv",
      action: { kind: "edit", value: "modificat după semnare" },
    });
    expect(edit.ok).toBe(false);
    if (!edit.ok) expect(edit.error.code).toBe("CONFLICT");
  });

  it("another physician cannot confirm the draft", async () => {
    const { visitId, practiceId } = await seedVisit(READY_FIELDS);
    const stranger: PracticeContext = {
      practiceId,
      memberId: randomUUID(),
      isAdmin: false,
      clinicalRole: "physician",
    };
    const result = await confirmNoteForContext(stranger, { visitId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GONE");
  });
});
