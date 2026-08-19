import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { getPreVisitBriefForContext } from "@/features/scribe/server/brief";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// TASK-089: the brief recaps ONLY the calling physician's own confirmed
// notes — capped, newest first, with nomenclature labels and prescription
// lines; a colleague's notes never leak in (clinical scoping is individual).

const drId = randomUUID();
const otherDr = randomUUID();
const patientId = randomUUID();

let practiceId = "";
let versionId = "";
let icdCode = "";

const ctx = (memberId: string = drId): PracticeContext => ({
  practiceId,
  memberId,
  isAdmin: false,
  clinicalRole: "physician",
});

async function seedConfirmedNote(input: {
  physician: string;
  daysAgo: number;
  motiv: string;
  codes?: string[];
  rx?: { drug: string; dose: string | null }[];
}) {
  const visitId = randomUUID();
  const noteId = randomUUID();
  // text[] as a PG array literal — a raw JS array interpolates as a tuple.
  const codesLiteral = `{${(input.codes ?? []).join(",")}}`;
  await runWithPracticeContext(ctx(input.physician), async (tx) => {
    await tx.execute(sql`
      insert into tier2.visits
        (id, practice_id, patient_id, physician_id, note_template_version_id, status)
      values (${visitId}, ${practiceId}, ${patientId}, ${input.physician},
              ${versionId}, 'confirmed')
    `);
    await tx.execute(sql`
      insert into tier2.notes
        (id, visit_id, practice_id, physician_id, patient_id,
         template_version_id, fields, icd10_codes, confirmed_by, confirmed_at)
      values (${noteId}, ${visitId}, ${practiceId}, ${input.physician}, ${patientId},
              ${versionId}, ${JSON.stringify({ motiv: input.motiv })}::jsonb,
              ${codesLiteral}::text[], ${input.physician},
              now() - make_interval(days => ${input.daysAgo}))
    `);
    if (input.rx) {
      const [rx] = (await tx.execute(sql`
        insert into tier2.prescriptions
          (note_id, practice_id, physician_id, patient_id)
        values (${noteId}, ${practiceId}, ${input.physician}, ${patientId})
        returning id
      `)) as unknown as { id: string }[];
      // W5-c: the brief reads tier2.prescription_line, not the jsonb column.
      let lineNo = 0;
      for (const line of input.rx) {
        lineNo += 1;
        await tx.execute(sql`
          insert into tier2.prescription_line
            (prescription_id, practice_id, physician_id, patient_id, line_no,
             commercial_name, dose, confirmed_by, confirmed_at)
          values (${rx.id}, ${practiceId}, ${input.physician}, ${patientId},
                  ${lineNo}, ${line.drug}, ${line.dose ?? null},
                  ${input.physician}, now())
        `);
      }
    }
  });
}

describe("pre-visit brief", () => {
  it("seeds practice, patient, and a mix of confirmed notes", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Brief",
        specialty: "general",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă brief",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    const [v1] = await db1
      .insert(formTemplateVersions)
      .values({
        templateId: template.id,
        version: 1,
        schema: { title: "v1", locale: "ro", fields: [] },
        publishedAt: new Date(),
      })
      .returning({ id: formTemplateVersions.id });
    versionId = v1.id;

    const [icd] = (await db1.execute(
      sql`select code from tier1.icd10_codes limit 1`,
    )) as unknown as { code: string }[];
    icdCode = icd?.code ?? "";
    expect(icdCode).toBeTruthy();

    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Pacient Brief', ${practiceId})
      `),
    );

    // Four own notes (only 3 should surface) + one foreign-physician note.
    await seedConfirmedNote({ physician: drId, daysAgo: 40, motiv: "Vizita veche" });
    await seedConfirmedNote({
      physician: drId,
      daysAgo: 20,
      motiv: "Control periodic",
      codes: [icdCode],
    });
    await seedConfirmedNote({
      physician: drId,
      daysAgo: 10,
      motiv: "Durere lombară",
      rx: [{ drug: "Ibuprofen", dose: "400 mg" }],
    });
    await seedConfirmedNote({ physician: drId, daysAgo: 5, motiv: "Reevaluare" });
    await seedConfirmedNote({
      physician: otherDr,
      daysAgo: 1,
      motiv: "SECRETUL colegului",
    });
  });

  it("returns the physician's OWN last 3 confirmed visits, newest first", async () => {
    const brief = await getPreVisitBriefForContext(ctx(), { patientId });
    expect(brief.visits).toHaveLength(3);
    expect(brief.visits.map((v) => v.headline)).toEqual([
      "Reevaluare",
      "Durere lombară",
      "Control periodic",
    ]);
    // The colleague's newer note never appears.
    expect(JSON.stringify(brief)).not.toContain("SECRETUL");
  });

  it("carries nomenclature labels and prescription lines", async () => {
    const brief = await getPreVisitBriefForContext(ctx(), { patientId });
    const withDx = brief.visits.find((v) => v.diagnoses.length > 0);
    expect(withDx?.diagnoses[0].code).toBe(icdCode);
    expect(withDx?.diagnoses[0].label.length).toBeGreaterThan(0);

    const withRx = brief.visits.find((v) => v.prescriptions.length > 0);
    expect(withRx?.prescriptions).toEqual([{ drug: "Ibuprofen", dose: "400 mg" }]);
  });

  it("the colleague's own brief sees only their note", async () => {
    const brief = await getPreVisitBriefForContext(ctx(otherDr), { patientId });
    expect(brief.visits).toHaveLength(1);
    expect(brief.visits[0].headline).toBe("SECRETUL colegului");
  });
});
