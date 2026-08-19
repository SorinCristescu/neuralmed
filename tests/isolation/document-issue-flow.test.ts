import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  listDocumentOptionsForContext,
  previewDocumentForContext,
} from "@/features/documents/server/issue-flow";
import { listIssuedDocumentsForContext } from "@/features/documents/server/issued";
import { seedPlatformDocumentTemplates } from "@/features/documents/server/templates";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";

// W7 UI (plan phase B). The preview/issue flow and the issued-documents read
// path that did not exist.
//
// ⚠️ issueDocumentForContext itself is NOT exercised here: it renders a PDF and
// uploads to Supabase storage, which this environment does not have (the same
// missing bucket that fails form-drafting in the baseline). Everything up to
// and including the confirmed-content gate IS exercised, which is the part
// that decides whether a document may exist at all.

const practiceId = randomUUID();
let physicianId = "";
const patientId = randomUUID();
const templateVersionId = randomUUID();
let confirmedVisitId = "";
let draftVisitId = "";
let ctx: PracticeContext;

describe("W7 UI — document preview and issued list", () => {
  beforeAll(async () => {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty, address_line, city)
      VALUES (${practiceId}, ${"org_docflow_" + practiceId.slice(0, 8)},
              'Cabinet Documente', 'cardiologie', 'Str. Test 1', 'București')
      ON CONFLICT (id) DO NOTHING
    `);
    const [doc] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Documente",
        specialty: "Cardiologie",
        // 0072. Without it renderDocument refuses every template, because
        // {{physician.parafa}} appears in every free-form body — see the
        // "refuses rather than blanking" test below.
        parafa: "C12345",
      })
      .returning({ id: members.id });
    physicianId = doc.id;
    ctx = { practiceId, memberId: physicianId, isAdmin: false, clinicalRole: "physician" };

    await seedPlatformDocumentTemplates();

    await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id, date_of_birth)
        VALUES (${patientId}, 'Ion Popescu', ${practiceId}, '1980-05-05')
      `);
      const mk = async (status: string) => {
        const rows = (await tx.execute(sql`
          INSERT INTO tier2.visits
            (practice_id, physician_id, patient_id, note_template_version_id, status)
          VALUES (${practiceId}, ${physicianId}, ${patientId}, ${templateVersionId}, ${status})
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
        VALUES (${confirmedVisitId}, ${practiceId}, ${physicianId}, ${patientId},
                ${templateVersionId},
                ${JSON.stringify({ motivul_prezentarii: "Dispnee de efort." })}::jsonb,
                '{}', ${physicianId})
      `);
      await tx.execute(sql`
        INSERT INTO tier2.visit_diagnosis
          (visit_id, practice_id, icd10_code, icd10_label, rank)
        VALUES (${confirmedVisitId}, ${practiceId}, 'J45.9', 'Astm, nespecificat', 'principal')
      `);
    });
  });

  it("🔴 lists the statutory five as unavailable WITH their reason", async () => {
    // A physician who simply cannot find "certificat de concediu medical"
    // concludes the platform is broken. One who reads that the CNAS layout is
    // unpublished knows it is an external constraint. Hiding them is worse.
    const options = await listDocumentOptionsForContext(ctx);
    expect(options).toHaveLength(11);

    const sickLeave = options.find((o) => o.kind === "sick_leave");
    expect(sickLeave?.unavailable).toBe(true);
    expect(sickLeave?.reason).toBeTruthy();
    expect(sickLeave!.reason!.length).toBeGreaterThan(20);

    const letter = options.find((o) => o.kind === "medical_letter");
    expect(letter?.unavailable).toBe(false);
    expect(letter?.reason).toBeNull();
  });

  it("🔴 an UNCONFIRMED visit cannot be previewed", async () => {
    const result = await previewDocumentForContext(ctx, {
      visitId: draftVisitId,
      kind: "medical_letter",
      question: "Vă rog evaluare.",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("UNCONFIRMED");
  });

  it("a confirmed visit previews with the patient name and signed diagnosis", async () => {
    const result = await previewDocumentForContext(ctx, {
      visitId: confirmedVisitId,
      kind: "medical_letter",
      question: "Vă rog evaluare de specialitate.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // The patient name comes from tier2 (the audited read), not from the
    // tier1 practice identity — a document with a blank patient is not a
    // document.
    expect(result.body).toContain("Ion Popescu");
    expect(result.body).toContain("J45.9 — Astm, nespecificat");
    expect(result.body).toContain("Dr. Documente");
    expect(result.body).toContain("Vă rog evaluare de specialitate.");
    // Nothing unresolved survived.
    expect(result.body).not.toContain("{{");
  });

  it("🔴 refuses a statutory kind even when asked directly", async () => {
    // The dialog disables these, but a direct POST must be refused too —
    // server functions are reachable without the UI.
    const result = await previewDocumentForContext(ctx, {
      visitId: confirmedVisitId,
      kind: "sick_leave",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // No template exists to resolve, so the deferral reason surfaces.
    expect(result.error.message.length).toBeGreaterThan(20);
  });

  it("🔴 a missing parafa REFUSES the document rather than blanking it", async () => {
    // 🔴 THE RULE THIS PINS. §5.4 requires the parafa on every issued
    // document, and every free-form body references {{physician.parafa}}. A
    // physician who has not set one must get a REFUSAL naming the missing
    // field — not a referral with a blank stamp, which a receiving colleague
    // reads as absent rather than pending.
    const [noParafa] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. FărăParafă",
        specialty: "Cardiologie",
      })
      .returning({ id: members.id });

    // Their own visit, so the confirmed-content gate is not what refuses.
    const otherVisit = await runWithPracticeContext(
      { ...ctx, memberId: noParafa.id },
      async (tx) => {
        const rows = (await tx.execute(sql`
          INSERT INTO tier2.visits
            (practice_id, physician_id, patient_id, note_template_version_id, status)
          VALUES (${practiceId}, ${noParafa.id}, ${patientId}, ${templateVersionId}, 'confirmed')
          RETURNING id
        `)) as unknown as { id: string }[];
        await tx.execute(sql`
          INSERT INTO tier2.notes
            (visit_id, practice_id, physician_id, patient_id, template_version_id,
             fields, icd10_codes, confirmed_by)
          VALUES (${rows[0].id}, ${practiceId}, ${noParafa.id}, ${patientId},
                  ${templateVersionId}, '{"motiv":"x"}'::jsonb, '{}', ${noParafa.id})
        `);
        return rows[0].id;
      },
    );

    const result = await previewDocumentForContext(
      { ...ctx, memberId: noParafa.id },
      { visitId: otherVisit, kind: "medical_letter", question: "Text." },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // Names the field, so the physician knows to go and set it.
    expect(result.error.message).toContain("physician.parafa");
  });

  it("the issued-documents list is empty until something is issued", async () => {
    const docs = await listIssuedDocumentsForContext(ctx, patientId);
    expect(docs).toEqual([]);
  });

  it("🔴 lists ONLY issued documents, not the patient's other files", async () => {
    // tier2.lab_documents holds seven kinds since 0067. A panel titled
    // "documents we issued" showing a patient's own upload would be a lie
    // about provenance.
    await runWithPracticeContext(ctx, async (tx) => {
      await tx.execute(sql`
        insert into tier2.lab_documents
          (practice_id, patient_id, physician_id, kind, source, file_name,
           content_type, byte_size, storage_path, sha256, reviewed_by, reviewed_at)
        values (${practiceId}, ${patientId}, ${physicianId}, 'issued_document',
                'practice', 'Scrisoare medicală — 2026-08-01', 'application/pdf',
                2048, ${practiceId + "/x/issued.pdf"}, ${"a".repeat(64)},
                ${physicianId}, now())
      `);
      await tx.execute(sql`
        insert into tier2.lab_documents
          (practice_id, patient_id, physician_id, kind, source, file_name,
           content_type, byte_size, storage_path)
        values (${practiceId}, ${patientId}, ${physicianId}, 'lab_report',
                'practice', 'buletin-analize.pdf', 'application/pdf',
                1024, ${practiceId + "/x/lab.pdf"})
      `);
    });

    const docs = await listIssuedDocumentsForContext(ctx, patientId);
    expect(docs).toHaveLength(1);
    expect(docs[0].title).toContain("Scrisoare medicală");
    // The content hash is what makes an issued PDF provable as unmodified.
    expect(docs[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("another practice sees no issued documents", async () => {
    const other = randomUUID();
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${other}, ${"org_docflow2_" + other.slice(0, 8)}, 'Alt cabinet', 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
    const docs = await listIssuedDocumentsForContext(
      { ...ctx, practiceId: other },
      patientId,
    );
    expect(docs).toEqual([]);
  });
});
