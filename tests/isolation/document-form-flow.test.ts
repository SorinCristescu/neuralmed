import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { listDocumentOptionsForContext } from "@/features/documents/server/issue-flow";
import {
  issueFormDocumentForContext,
  prepareFormDocumentForContext,
} from "@/features/documents/server/form-documents";
import { STARTERS } from "@/features/forms/starters";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members } from "@/lib/db/tier1/schema";

// 0080 — a medical document issued from a FORM: once a practice publishes a
// medical_document form for a kind, that kind is offered in form mode (even a
// statutory one), prefilled from the confirmed visit, and validated on issue.
// The PDF upload itself is not exercised (no storage bucket here — see
// document-issue-flow.test.ts); everything that decides whether a document
// may exist and what it says is.

const practiceId = randomUUID();
const patientId = randomUUID();
const noteVersionId = randomUUID();
let ctx: PracticeContext;
let confirmedVisitId = "";
let draftVisitId = "";

describe("form-based medical documents", () => {
  beforeAll(async () => {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${practiceId}, ${"org_docform_" + practiceId.slice(0, 8)}, 'Cabinet Formulare Documente', 'cardiologie')
    `);
    const [doc] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Scrisoare",
        specialty: "Cardiologie",
        parafa: "C54321",
      })
      .returning({ id: members.id });
    ctx = { practiceId, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };

    // The practice adopts and publishes the Anexa 43 letter.
    const starter = STARTERS.doc_medical_letter;
    const [tpl] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "medical_document",
        name: starter.name,
        status: "active",
        currentVersion: 1,
        source: "starter_template",
        sourceStarterKey: "doc_medical_letter",
      })
      .returning({ id: formTemplates.id });
    await db1.insert(formTemplateVersions).values({
      templateId: tpl.id,
      version: 1,
      schema: starter.schema,
      publishedAt: new Date(),
    });

    await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id, date_of_birth, cnp)
        VALUES (${patientId}, 'Maria Ionescu', ${practiceId}, '1975-03-02', '2750302400019')
      `);
      const mk = async (status: string) => {
        const rows = (await tx.execute(sql`
          INSERT INTO tier2.visits
            (practice_id, physician_id, patient_id, note_template_version_id, status)
          VALUES (${practiceId}, ${ctx.memberId}, ${patientId}, ${noteVersionId}, ${status})
          RETURNING id
        `)) as unknown as { id: string }[];
        return rows[0].id;
      };
      confirmedVisitId = await mk("confirmed");
      draftVisitId = await mk("draft_ready");
      await tx.execute(sql`
        INSERT INTO tier2.notes
          (visit_id, practice_id, physician_id, patient_id, template_version_id,
           fields, icd10_codes, confirmed_by)
        VALUES (${confirmedVisitId}, ${practiceId}, ${ctx.memberId}, ${patientId}, ${noteVersionId},
                ${JSON.stringify({ anamneza: "HTA de 5 ani.", motive_prezentare: "Palpitații." })}::jsonb,
                '{}', ${ctx.memberId})
      `);
      await tx.execute(sql`
        INSERT INTO tier2.visit_diagnosis (visit_id, practice_id, icd10_code, icd10_label, rank)
        VALUES (${confirmedVisitId}, ${practiceId}, 'I10', 'Hipertensiunea esențială (primară)', 'principal')
      `);
    });
  });

  it("offers the kind in FORM mode once the practice has a published form", async () => {
    const options = await listDocumentOptionsForContext(ctx);
    const letter = options.find((o) => o.kind === "medical_letter");
    expect(letter).toMatchObject({ mode: "form", unavailable: false });
    // A kind without a form keeps the legacy behaviour.
    expect(options.find((o) => o.kind === "sick_leave")).toMatchObject({ mode: "text", unavailable: true });
  });

  it("prefills from the confirmed visit: signed diagnoses and same-key note fields", async () => {
    const r = await prepareFormDocumentForContext(ctx, { visitId: confirmedVisitId, kind: "medical_letter" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.schema.documentKind).toBe("medical_letter");
    expect(r.data.initialValues.diagnostic).toEqual([
      { code: "I10", name: "Hipertensiunea esențială (primară)" },
    ]);
    expect(r.data.initialValues.anamneza).toBe("HTA de 5 ani.");
    expect(r.data.initialValues.motive_prezentare).toBe("Palpitații.");
  });

  it("🔴 refuses an unconfirmed visit", async () => {
    const prep = await prepareFormDocumentForContext(ctx, { visitId: draftVisitId, kind: "medical_letter" });
    expect(prep.ok).toBe(false);
    if (!prep.ok) expect(prep.error.code).toBe("UNCONFIRMED");
    const issue = await issueFormDocumentForContext(ctx, {
      visitId: draftVisitId,
      kind: "medical_letter",
      values: {},
    });
    expect(issue.ok).toBe(false);
    if (!issue.ok) expect(issue.error.code).toBe("UNCONFIRMED");
  });

  it("validates mandatory fields and nomenclature codes before anything is issued", async () => {
    const missing = await issueFormDocumentForContext(ctx, {
      visitId: confirmedVisitId,
      kind: "medical_letter",
      values: { motive_prezentare: "Palpitații." },
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("VALIDATION");

    const badCode = await issueFormDocumentForContext(ctx, {
      visitId: confirmedVisitId,
      kind: "medical_letter",
      values: {
        nr_inregistrare: "123",
        motive_prezentare: "Palpitații.",
        afectiune_oncologica: "nu",
        diagnostic: [{ code: "ZZ.999" }],
        anamneza: "HTA.",
        examen_clinic_general: "Normal.",
        indicatie_revenire: "nu",
        prescriptie: "nu_necesara",
        concediu_medical: "nu_necesar",
        ingrijiri_domiciliu: "nu_necesara",
        dispozitive_medicale: "nu_necesara",
        cale_transmitere: "prin_asigurat",
      },
    });
    expect(badCode.ok).toBe(false);
    if (!badCode.ok) {
      expect(badCode.error.code).toBe("VALIDATION");
      expect(badCode.error.message).toContain("ZZ.999");
    }
  });
});
