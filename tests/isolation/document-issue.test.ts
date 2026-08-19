import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { DEFERRED_DOCUMENTS } from "@/features/documents/catalogue";
import { markReferralIssued } from "@/features/documents/server/archive";
import { renderForVisit } from "@/features/documents/server/issue";
import {
  resolveDocumentTemplate,
  seedPlatformDocumentTemplates,
} from "@/features/documents/server/templates";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";

// W7-b/c/d acceptance (spec Phase F gate, :1148): "referrals generate only
// from confirmed visits; required fields validated before issuing; statutory
// layouts unaltered; issued PDFs land in patient_document."
//
// ⚠️ THE FIRST TEST IS THE GATE. Everything else in W7 is convenience; a
// document generated from an UNCONFIRMED visit is unreviewed clinical text
// sent to a colleague under a physician's parafa. The confirmed-only rule is
// enforced by the absence of a tier2.notes row, not by a status check — which
// is why buildVisitContext returns null and there is nothing to override.

const practiceId = randomUUID();
const physicianId = randomUUID();
const patientId = randomUUID();
const templateVersionId = randomUUID();
let confirmedVisitId = "";
let draftVisitId = "";

const ctx: PracticeContext = {
  practiceId,
  memberId: physicianId,
  isAdmin: false,
  clinicalRole: "physician",
};

const IDENTITY = {
  "patient.full_name": "Ion Popescu",
  "physician.full_name": "Dr. Test",
  "physician.specialty": "Cardiologie",
  "physician.parafa": "C12345",
  "practice.name": "Cabinet Documente",
  "practice.address": "Str. Test 1",
  "patient.birth_date": "1980-05-05",
  "referral.question": "Vă rog evaluare de specialitate.",
};

describe("W7 — document issuing", () => {
  beforeAll(async () => {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${practiceId}, ${"org_doc_" + practiceId.slice(0, 8)},
              'Cabinet Documente', 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
    await seedPlatformDocumentTemplates();

    await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${patientId}, 'Ion Popescu', ${practiceId})
      `);
      const mkVisit = async (status: string) => {
        const rows = (await tx.execute(sql`
          INSERT INTO tier2.visits
            (practice_id, physician_id, patient_id, note_template_version_id, status)
          VALUES (${practiceId}, ${physicianId}, ${patientId},
                  ${templateVersionId}, ${status})
          RETURNING id
        `)) as unknown as { id: string }[];
        return rows[0].id;
      };
      confirmedVisitId = await mkVisit("confirmed");
      draftVisitId = await mkVisit("draft_ready");

      // Only the first visit gets a SIGNED note. Its existence is the
      // confirmation — tier2.notes rows are created by confirmNote alone.
      await tx.execute(sql`
        INSERT INTO tier2.notes
          (visit_id, practice_id, physician_id, patient_id, template_version_id,
           fields, icd10_codes, confirmed_by)
        VALUES (${confirmedVisitId}, ${practiceId}, ${physicianId}, ${patientId},
                ${templateVersionId},
                ${JSON.stringify({
                  motivul_prezentarii: "Dispnee de efort de 3 săptămâni.",
                  examen_obiectiv: "Murmur vezicular prezent bilateral.",
                })}::jsonb,
                '{}', ${physicianId})
      `);
      await tx.execute(sql`
        INSERT INTO tier2.visit_diagnosis
          (visit_id, practice_id, icd10_code, icd10_label, rank)
        VALUES (${confirmedVisitId}, ${practiceId}, 'J45.9', 'Astm, nespecificat', 'principal')
      `);
    });
  });

  // -------------------------------------------------------------------------
  // 🔴 The Phase F gate
  // -------------------------------------------------------------------------

  it("🔴 an UNCONFIRMED visit cannot produce a document", async () => {
    const template = await resolveDocumentTemplate(practiceId, "medical_letter");
    expect(template).not.toBeNull();

    const result = await renderForVisit(ctx, {
      visitId: draftVisitId,
      template: template!,
      extra: IDENTITY,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("UNCONFIRMED");
  });

  it("a confirmed visit renders, carrying the SIGNED diagnosis", async () => {
    const template = await resolveDocumentTemplate(practiceId, "medical_letter");
    const result = await renderForVisit(ctx, {
      visitId: confirmedVisitId,
      template: template!,
      extra: IDENTITY,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // From tier2.visit_diagnosis, with the LABEL — a referral that says
    // "J45.9" and not "Astm" is unreadable to the receiving colleague.
    expect(result.body).toContain("J45.9 — Astm, nespecificat");
    // The confirmed note's content, not the mutable draft.
    expect(result.body).toContain("Dispnee de efort");
    expect(result.body).toContain("Dr. Test");
    // Nothing unresolved survived into the output.
    expect(result.body).not.toContain("{{");
  });

  it("refuses when a required field is missing, naming it", async () => {
    // §8.5: "a referral missing the diagnosis or the clinical summary cannot
    // be issued". Here the physician identity is withheld.
    const template = await resolveDocumentTemplate(practiceId, "medical_letter");
    const withoutPhysician = { ...IDENTITY };
    delete (withoutPhysician as Record<string, string>)["physician.full_name"];
    const result = await renderForVisit(ctx, {
      visitId: confirmedVisitId,
      template: template!,
      extra: withoutPhysician,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("VALIDATION");
    expect(result.error.message).toContain("physician.full_name");
  });

  // -------------------------------------------------------------------------
  // The statutory deferral
  // -------------------------------------------------------------------------

  it("🔴 no statutory template exists to resolve — the deferral is in the DATA", async () => {
    // Not "a rule someone remembers": the catalogue's statutory five have
    // body: null, document_template.body is NOT NULL, so the schema itself
    // refuses to store one. resolveDocumentTemplate therefore returns null and
    // there is no issuing path to guard.
    for (const entry of DEFERRED_DOCUMENTS) {
      const template = await resolveDocumentTemplate(practiceId, entry.kind);
      expect(template, `${entry.d} must not be issuable`).toBeNull();
    }
  });

  it("seeds only the six free-form documents, and reports the five it skipped", async () => {
    const result = await seedPlatformDocumentTemplates();
    // Idempotent — the beforeAll already seeded, so nothing new lands.
    expect(result.seeded).toBe(0);
    expect(result.skipped).toHaveLength(5);
    // The skip carries a reason a human can act on, rather than silence.
    for (const s of result.skipped) expect(s.reason.length).toBeGreaterThan(20);

    const rows = await db1.execute(sql`
      select kind from tier1.document_template where practice_id is null
    `);
    const kinds = (rows as unknown as { kind: string }[]).map((r) => r.kind);
    expect(kinds).toContain("medical_letter");
    expect(kinds).toContain("visit_summary");
    expect(kinds).not.toContain("sick_leave");
    expect(kinds).not.toContain("specialist_referral");
  });

  // -------------------------------------------------------------------------
  // Two-level resolution
  // -------------------------------------------------------------------------

  it("a practice template overrides the platform one", async () => {
    await db1.execute(sql`
      insert into tier1.document_template
        (practice_id, kind, name, is_official_form, status, body, required_fields)
      values (${practiceId}, 'medical_letter', 'Scrisoarea cabinetului', false,
              'active', 'Varianta cabinetului: {{patient.full_name}}',
              ARRAY['patient.full_name']::text[])
    `);
    const template = await resolveDocumentTemplate(practiceId, "medical_letter");
    expect(template?.practiceId).toBe(practiceId);
    expect(template?.body).toContain("Varianta cabinetului");
  });

  it("🔴 a practice CANNOT issue an official form from its own template", async () => {
    // §5.4: the layout is prescribed and must not be restyled. A practice row
    // flagged official is the practice's own idea of the CNAS form.
    await db1.execute(sql`
      insert into tier1.document_template
        (practice_id, kind, name, is_official_form, status, body, required_fields)
      values (${practiceId}, 'sick_leave', 'Concediu (versiunea noastră)', true,
              'active', 'Certificat: {{patient.full_name}}',
              ARRAY['patient.full_name']::text[])
    `);
    const template = await resolveDocumentTemplate(practiceId, "sick_leave");
    expect(template).not.toBeNull();

    const result = await renderForVisit(ctx, {
      visitId: confirmedVisitId,
      template: template!,
      extra: IDENTITY,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("STATUTORY");
  });

  // -------------------------------------------------------------------------
  // The 0067 constraints
  // -------------------------------------------------------------------------

  it("🔴 a referral cannot be marked issued without a confirming physician", async () => {
    // §5.4: "Physician reviews and confirms before issuing — the referral is a
    // clinical artefact, not an automatic export." A constraint, not a
    // convention: the state is unrepresentable.
    const noteRows = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.notes where visit_id = ${confirmedVisitId}
      `)) as unknown as { id: string }[],
    );
    const noteId = noteRows[0].id;

    let error = "";
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          insert into tier2.referral_letters
            (visit_id, note_id, practice_id, physician_id, patient_id,
             recipient, body, status, issued_at)
          values (${confirmedVisitId}, ${noteId}, ${practiceId}, ${physicianId},
                  ${patientId}, 'Dr. Coleg', 'text', 'issued', now())
        `),
      );
    } catch (err) {
      let cur: unknown = err;
      while (cur instanceof Error) {
        error += ` ${cur.message}`;
        cur = cur.cause;
      }
    }
    expect(error).toMatch(/issue_requires_confirmation/i);
  });

  it("a certificate period cannot end before it starts", async () => {
    // A slip with statutory consequence: the sick-leave indemnity is computed
    // from these two dates.
    let error = "";
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          insert into tier2.medical_certificate
            (patient_id, practice_id, physician_id, kind, start_date, end_date)
          values (${patientId}, ${practiceId}, ${physicianId}, 'sick_leave',
                  '2026-03-10', '2026-03-01')
        `),
      );
    } catch (err) {
      let cur: unknown = err;
      while (cur instanceof Error) {
        error += ` ${cur.message}`;
        cur = cur.cause;
      }
    }
    expect(error).toMatch(/period_ordered/i);
  });

  it("🔴 issuing cannot confirm on the physician's behalf", async () => {
    // markReferralIssued sets issued_at and the document link; it deliberately
    // does NOT set confirmed_by. §5.4 requires the physician to review and
    // confirm BEFORE issuing, so a function that could do both would collapse
    // the human-in-the-loop step into an automatic export.
    const noteRows = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.notes where visit_id = ${confirmedVisitId}
      `)) as unknown as { id: string }[],
    );
    const [draft] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        insert into tier2.referral_letters
          (visit_id, note_id, practice_id, physician_id, patient_id,
           recipient, body, status)
        values (${confirmedVisitId}, ${noteRows[0].id}, ${practiceId},
                ${physicianId}, ${patientId}, 'Dr. Coleg', 'text', 'draft')
        returning id
      `)) as unknown as { id: string }[],
    );

    // An UNCONFIRMED referral cannot be issued — the update matches no row.
    const refused = await markReferralIssued(ctx, {
      referralId: draft.id,
      documentId: randomUUID(),
      deliveredVia: "printed",
    });
    expect(refused.ok).toBe(false);

    const still = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select status from tier2.referral_letters where id = ${draft.id}
      `)) as unknown as { status: string }[],
    );
    expect(still[0].status).toBe("draft");
  });

  it("a document defaults to lab_report/practice — no existing row changed meaning", async () => {
    // 0067 added `kind` and `source` to the table that was tier2.lab_documents.
    // Their defaults are what every pre-existing row already IS, so the
    // migration needed no backfill and no reader changed behaviour.
    const rows = await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        insert into tier2.lab_documents
          (practice_id, patient_id, physician_id, file_name, content_type,
           byte_size, storage_path)
        values (${practiceId}, ${patientId}, ${physicianId}, 'buletin.pdf',
                'application/pdf', 1024, ${practiceId + "/x/y.pdf"})
      `);
      return (await tx.execute(sql`
        select kind, source, reviewed_at from tier2.lab_documents
        where patient_id = ${patientId}
      `)) as unknown as { kind: string; source: string; reviewed_at: string | null }[];
    });
    expect(rows[0].kind).toBe("lab_report");
    expect(rows[0].source).toBe("practice");
    // 🔴 §10.3: a document is unreviewed until a physician reviews it, and the
    // ABSENCE is the mark — so it cannot be silently treated as reviewed by
    // forgetting to set a flag.
    expect(rows[0].reviewed_at).toBeNull();
  });
});
