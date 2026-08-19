import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { assistantClinicalContext } from "@/features/assistant/server/clinicalContext";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, practices } from "@/lib/db/tier1/schema";

// TASK-101 (CI-blocking, live DB): the ONE sanctioned raw-PHI path. Only the
// TREATING physician for the patient gets the context; a colleague in the
// same practice, a physician in another practice, and a non-physician all
// get null. (The per-read audit is structural: the read runs through the
// audited session wrapper, which writes the access_log row fail-closed
// before any PHI — proven in tier2-core's audit test.)

async function seedPracticeWithPatient() {
  const suffix = randomUUID().slice(0, 12);
  const docA = randomUUID(); // treating physician
  const docB = randomUUID(); // same-practice colleague — NOT treating
  const patientId = randomUUID();
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_acc_${suffix}`, name: "Cabinet ACC", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });

  const ctx = (memberId: string): PracticeContext => ({
    practiceId: practice.id,
    memberId,
    isAdmin: false,
    clinicalRole: "physician",
  });

  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Ana Popescu', '+40740111222', ${practice.id})
    `);
    const [v] = (await tx.execute(sql`
      insert into tier2.visits
        (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${docA}, ${patientId}, ${ver.id}, 'confirmed', now())
      returning id
    `)) as unknown as { id: string }[];
    const [n] = (await tx.execute(sql`
      insert into tier2.notes
        (visit_id, practice_id, physician_id, patient_id, template_version_id,
         fields, icd10_codes, confirmed_by)
      values (${v.id}, ${practice.id}, ${docA}, ${patientId}, ${ver.id},
              '{"motiv":"durere toracică","tensiune":"145"}'::jsonb, '{}', ${docA})
      returning id
    `)) as unknown as { id: string }[];
    const [rx] = (await tx.execute(sql`
      insert into tier2.prescriptions
        (note_id, practice_id, physician_id, patient_id)
      values (${n.id}, ${practice.id}, ${docA}, ${patientId})
      returning id
    `)) as unknown as { id: string }[];
    // W5-c: the context reads tier2.prescription_line, not the jsonb column.
    await tx.execute(sql`
      insert into tier2.prescription_line
        (prescription_id, practice_id, physician_id, patient_id, line_no,
         commercial_name, dose, frequency, duration_text, duration_days,
         confirmed_by, confirmed_at)
      values (${rx.id}, ${practice.id}, ${docA}, ${patientId}, 1,
              'Bisoprolol', '5mg', '1/zi', '30 zile', 30, ${docA}, now())
    `);
  });

  return { practiceId: practice.id, docA, docB, patientId, ctx };
}

describe("assistantClinicalContext (TASK-101)", () => {
  it("the treating physician receives the raw, flagged context", async () => {
    const s = await seedPracticeWithPatient();
    const result = await assistantClinicalContext(s.ctx(s.docA), s.patientId);
    expect(result).not.toBeNull();
    expect(result?.source).toBe("authorizedPhysicianContext");
    expect(result?.patient.fullName).toBe("Ana Popescu");
    expect(result?.visits).toHaveLength(1);
    expect(result?.visits[0].noteFields).toMatchObject({ motiv: "durere toracică" });
    expect(result?.prescriptions[0].lines[0].drug).toBe("Bisoprolol");
  });

  it("a same-practice colleague who never treated the patient gets null", async () => {
    const s = await seedPracticeWithPatient();
    expect(await assistantClinicalContext(s.ctx(s.docB), s.patientId)).toBeNull();
  });

  it("a physician from another practice gets null (RLS)", async () => {
    const s = await seedPracticeWithPatient();
    const [other] = await db1
      .insert(practices)
      .values({ clerkOrgId: `org_acc2_${randomUUID().slice(0, 12)}`, name: "Alt Cabinet", specialty: "cardiologie" })
      .returning({ id: practices.id });
    const foreign: PracticeContext = {
      practiceId: other.id,
      memberId: randomUUID(),
      isAdmin: false,
      clinicalRole: "physician",
    };
    expect(await assistantClinicalContext(foreign, s.patientId)).toBeNull();
  });

  it("non-physician roles get null regardless of practice", async () => {
    const s = await seedPracticeWithPatient();
    const assistant: PracticeContext = {
      practiceId: s.practiceId,
      memberId: randomUUID(),
      isAdmin: true, // even an admin — clinical content is physician-owned
      clinicalRole: "assistant",
    };
    expect(await assistantClinicalContext(assistant, s.patientId)).toBeNull();
  });

  it("an unknown patient id is null, indistinguishable from not-treating", async () => {
    const s = await seedPracticeWithPatient();
    expect(await assistantClinicalContext(s.ctx(s.docA), randomUUID())).toBeNull();
  });
});
