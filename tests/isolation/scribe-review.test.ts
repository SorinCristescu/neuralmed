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
  getReviewForContext,
  reviewFieldForContext,
  reviewIcd10ForContext,
  reviewMedicationLineForContext,
} from "@/features/scribe/server/review";

// TASK-040/041 (FR-009/FR-012/FR-013, CI-blocking against the live DB):
// per-field review persistence, the no-bulk-confirm medication guard, and
// the nomenclature-only icd10 commitment — through the REAL access path.

const SCHEMA = {
  title: "Notă test review",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motivul prezentării", type: "text", required: true },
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
  ],
};

const FIELDS = {
  motiv: {
    value: "palpitații",
    confidence: 0.9,
    evidence: "se prezintă pentru palpitații",
    status: "pending",
  },
  diagnostic: {
    value: ["fibrilație atrială"],
    confidence: 0.8,
    evidence: null,
    status: "pending",
  },
  tratament: {
    value: [
      { drug: "Metoprolol", dose: "50 mg", frequency: "2x/zi", duration: null },
      { drug: "Apixaban", dose: "5 mg", frequency: "2x/zi", duration: null },
    ],
    confidence: 0.85,
    evidence: null,
    status: "pending",
  },
};

describe("scribe review (per-field, medication lines, icd10)", () => {
  let ctx: PracticeContext;
  let visitId = "";
  let practiceId = "";

  it("seeds a draft_ready visit with a note draft", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_rev_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Review Test",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;
    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă test review",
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
    ctx = { practiceId, memberId: physicianId, isAdmin: false, clinicalRole: "physician" };

    visitId = await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Pacient Review', ${practiceId})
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
        values (${visit}, ${practiceId}, ${physicianId},
                'text brut', 'Pacientul ⟦PERSOANĂ_1⟧ se prezintă pentru palpitații.')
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
        fields: FIELDS as never,
      });
      return visit;
    });

    const review = await getReviewForContext(ctx, { visitId });
    expect(review.ok).toBe(true);
    if (review.ok) {
      expect(review.data.schema.fields).toHaveLength(3);
      expect(review.data.redactedText).toContain("⟦PERSOANĂ_1⟧");
      expect(review.data.draft.fields.motiv.status).toBe("pending");
    }
  });

  it("confirm/reject/edit persist per action; edit freezes aiValue once", async () => {
    const confirmed = await reviewFieldForContext(ctx, {
      visitId,
      fieldKey: "motiv",
      action: { kind: "confirm" },
    });
    expect(confirmed.ok && confirmed.entry.status).toBe("confirmed");

    const edited = await reviewFieldForContext(ctx, {
      visitId,
      fieldKey: "motiv",
      action: { kind: "edit", value: "palpitații și dispnee" },
    });
    expect(edited.ok && edited.entry.status).toBe("edited");
    expect(edited.ok && edited.entry.value).toBe("palpitații și dispnee");
    expect(edited.ok && edited.entry.aiValue).toBe("palpitații");

    // A second edit keeps the ORIGINAL aiValue (frozen once, FR-014).
    const again = await reviewFieldForContext(ctx, {
      visitId,
      fieldKey: "motiv",
      action: { kind: "edit", value: "dispnee" },
    });
    expect(again.ok && again.entry.aiValue).toBe("palpitații");
  });

  it("FR-012: field-level confirm on populated medication is refused; lines confirm one by one", async () => {
    const bulk = await reviewFieldForContext(ctx, {
      visitId,
      fieldKey: "tratament",
      action: { kind: "confirm" },
    });
    expect(bulk.ok).toBe(false);
    if (!bulk.ok) expect(bulk.error.code).toBe("VALIDATION");

    // FR-012 also forbids a field-level REJECT: it would discard every drug
    // at once and leave the per-line statuses contradictory.
    const bulkReject = await reviewFieldForContext(ctx, {
      visitId,
      fieldKey: "tratament",
      action: { kind: "reject" },
    });
    expect(bulkReject.ok).toBe(false);
    if (!bulkReject.ok) expect(bulkReject.error.code).toBe("VALIDATION");

    const first = await reviewMedicationLineForContext(ctx, {
      visitId,
      fieldKey: "tratament",
      lineIndex: 0,
      action: { kind: "confirm" },
    });
    expect(first.ok && first.entry.status).toBe("pending"); // line 2 still open
    expect(first.ok && first.entry.lineStatuses).toEqual([
      "confirmed",
      "pending",
    ]);

    const second = await reviewMedicationLineForContext(ctx, {
      visitId,
      fieldKey: "tratament",
      lineIndex: 1,
      action: { kind: "edit", line: { drug: "Apixaban", dose: "2,5 mg", frequency: "2x/zi", duration: null } },
    });
    expect(second.ok && second.entry.status).toBe("edited"); // all resolved
    expect(second.ok && second.entry.aiValue).not.toBeUndefined();

    const added = await reviewMedicationLineForContext(ctx, {
      visitId,
      fieldKey: "tratament",
      lineIndex: -1,
      action: {
        kind: "add",
        line: { drug: "Aspenter", dose: "75 mg", frequency: "1x/zi", duration: null },
      },
    });
    expect(added.ok && (added.entry.value as unknown[]).length).toBe(3);
    expect(added.ok && added.entry.lineStatuses?.[2]).toBe("edited");
  });

  it("FR-013: icd10 confirms only via nomenclature codes; junk codes are refused", async () => {
    const direct = await reviewFieldForContext(ctx, {
      visitId,
      fieldKey: "diagnostic",
      action: { kind: "confirm" },
    });
    expect(direct.ok).toBe(false); // AI terms are not confirmable

    const junk = await reviewIcd10ForContext(ctx, {
      visitId,
      fieldKey: "diagnostic",
      codes: ["ZZ999"],
    });
    expect(junk.ok).toBe(false);

    // A real code from the imported nomenclature.
    const [anyCode] = (await db1.execute(sql`
      select code, label_ro from tier1.icd10_codes limit 1
    `)) as unknown as { code: string; label_ro: string }[];
    if (!anyCode) return; // nomenclature not imported in this environment

    const picked = await reviewIcd10ForContext(ctx, {
      visitId,
      fieldKey: "diagnostic",
      codes: [anyCode.code],
    });
    expect(picked.ok).toBe(true);
    if (picked.ok) {
      expect(picked.entry.status).toBe("edited");
      expect(picked.entry.value).toEqual([
        { code: anyCode.code, name: anyCode.label_ro },
      ]);
      expect(picked.entry.aiValue).toEqual(["fibrilație atrială"]);
    }
  });

  it("another physician cannot touch the draft", async () => {
    const stranger: PracticeContext = {
      practiceId,
      memberId: randomUUID(),
      isAdmin: false,
      clinicalRole: "physician",
    };
    const attempt = await reviewFieldForContext(stranger, {
      visitId,
      fieldKey: "motiv",
      action: { kind: "confirm" },
    });
    expect(attempt.ok).toBe(false);
    if (!attempt.ok) expect(attempt.error.code).toBe("GONE");
  });
});
