import { randomUUID } from "node:crypto"

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  confirmReferralForContext,
  draftReferralForContext,
  getReferralForPdfForContext,
  listReferralsForContext,
} from "@/features/documents/server/referral";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  members,
  practices,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// TASK-088: the 🔴 referral contract — model drafts from the physician's
// OWN confirmed note only; the physician's EDITED text is what confirms;
// the PDF exists only after confirmation and merges identity post-model
// (the model prompt must never contain the patient's name).

const drClerk = `user_${randomUUID().slice(0, 12)}`;
const patientId = randomUUID();

let practiceId = "";
let drId = "";
let otherDrId = "";
let visitId = "";
let referralId = "";

const ctx = (memberId = drId): PracticeContext => ({
  practiceId,
  memberId,
  isAdmin: false,
  clinicalRole: "physician",
});

const DRAFT_TEXT =
  "Vă trimit pacientul pentru evaluare cardiologică. Motiv: durere toracică " +
  "la efort. Diagnostic: I10. Tratament actual: Metoprolol 50 mg.";

function claudeText(text: string) {
  return {
    content: [{ type: "text", text }],
    usage: { input_tokens: 10, output_tokens: 10 },
  } as unknown as Awaited<ReturnType<typeof runClaude>>;
}

describe("referral letters", () => {
  it("seeds a practice with a confirmed note", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Trimiteri",
        specialty: "cardiologie",
        addressLine: "Str. Exemplu 1",
        city: "București",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const [dr] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: drClerk,
        role: "physician",
        displayName: "Dr. Trimitere",
        specialty: "cardiologie",
        // 0083: confirming freezes the parafă onto the letter, so a physician
        // without one cannot confirm (document-signature.test.ts covers that).
        parafa: "C54321",
      })
      .returning({ id: members.id });
    drId = dr.id;
    otherDrId = randomUUID();

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă trimitere",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    const [v1] = await db1
      .insert(formTemplateVersions)
      .values({
        templateId: template.id,
        version: 1,
        schema: {
          title: "v1",
          locale: "ro",
          fields: [
            {
              key: "motiv",
              label: "Motivul prezentării",
              type: "text",
              required: false,
            },
          ],
        },
        publishedAt: new Date(),
      })
      .returning({ id: formTemplateVersions.id });

    visitId = randomUUID();
    await runWithPracticeContext(ctx(), async (tx) => {
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Nume Confidențial', ${practiceId})
      `);
      await tx.execute(sql`
        insert into tier2.visits
          (id, practice_id, patient_id, physician_id, note_template_version_id, status)
        values (${visitId}, ${practiceId}, ${patientId}, ${drId}, ${v1.id}, 'confirmed')
      `);
      await tx.execute(sql`
        insert into tier2.notes
          (visit_id, practice_id, physician_id, patient_id, template_version_id,
           fields, icd10_codes, confirmed_by)
        values (${visitId}, ${practiceId}, ${drId}, ${patientId}, ${v1.id},
                '{"motiv": "durere toracică la efort"}'::jsonb, '{}', ${drId})
      `);
    });
    expect(visitId).toBeTruthy();
  });

  it("DRAFT: model sees confirmed content, never the patient name; row lands as draft", async () => {
    let promptSeen = "";
    const result = await draftReferralForContext(
      ctx(),
      { visitId, recipient: "Cardiologie — Spital Județean" },
      {
        runClaudeFn: async (params) => {
          promptSeen = JSON.stringify(params.messages);
          expect(params.task).toBe("referral");
          expect(params.source).toBe("tier2_redacted");
          return claudeText(DRAFT_TEXT);
        },
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    referralId = result.referralId;

    expect(promptSeen).toContain("durere toracică");
    // PHI discipline: the patient's identity never enters the prompt.
    expect(promptSeen).not.toContain("Confidențial");

    const list = await listReferralsForContext(ctx(), { visitId });
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe("draft");
  });

  it("a colleague cannot draft from someone else's note", async () => {
    const result = await draftReferralForContext(
      ctx(otherDrId),
      { visitId, recipient: "Oriunde" },
      {
        runClaudeFn: async () => {
          throw new Error("must not reach the model");
        },
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GONE");
  });

  it("PDF refuses a DRAFT letter (nothing exists before confirmation)", async () => {
    const pdf = await getReferralForPdfForContext(ctx(), { referralId });
    expect(pdf.ok).toBe(false);
  });

  it("CONFIRM stores the physician's EDITED text; PDF merges identity post-model", async () => {
    const edited = DRAFT_TEXT + " Completare adăugată de medic la revizuire.";
    const result = await confirmReferralForContext(ctx(), {
      referralId,
      body: edited,
      recipient: "Cardiologie — Spital Județean",
    });
    expect(result.ok).toBe(true);

    // Re-confirm is refused (single 🔴 transition).
    const again = await confirmReferralForContext(ctx(), {
      referralId,
      body: "altceva",
      recipient: "X",
    });
    expect(again.ok).toBe(false);

    const pdf = await getReferralForPdfForContext(ctx(), { referralId });
    expect(pdf.ok).toBe(true);
    if (pdf.ok) {
      expect(pdf.data.body).toBe(edited);
      expect(pdf.data.patientName).toBe("Nume Confidențial");
      expect(pdf.data.practiceName).toBe("Cabinet Test Trimiteri");
      expect(pdf.data.physicianName).toBe("Dr. Trimitere");
      expect(pdf.data.parafa).toBe("C54321");
    }
  });
});
