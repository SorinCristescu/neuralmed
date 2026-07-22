import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { recallMonthsFrom, runPatientRecall } from "@/inngest/recall-inactive-patients";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  members,
  practices,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// TASK-090: the weekly recall creates physician tasks for patients past the
// practice's recall window — deduped against open recall tasks, scoped to
// the treating physician, capped.

const drClerk = `user_${randomUUID().slice(0, 12)}`;
const overduePatient = randomUUID();
const recentPatient = randomUUID();

let practiceId = "";
let drId = "";
let versionId = "";

const ctx = (): PracticeContext => ({
  practiceId,
  memberId: drId,
  isAdmin: false,
  clinicalRole: "physician",
});

async function openRecallTasks() {
  return runWithPracticeContext(ctx(), async (tx) =>
    (await tx.execute(sql`
      select patient_id, detail from tier2.tasks
      where practice_id = ${practiceId} and source = 'patient_recall'
        and status = 'open'
    `)) as unknown as { patient_id: string; detail: Record<string, unknown> }[],
  );
}

describe("patient recall job", () => {
  it("seeds a practice with an overdue and a recent patient", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Recall",
        specialty: "general",
        settings: { recallMonths: 6 },
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const [dr] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: drClerk,
        role: "physician",
        displayName: "Dr. Recall",
        specialty: "general",
      })
      .returning({ id: members.id });
    drId = dr.id;

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă recall",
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

    await runWithPracticeContext(ctx(), async (tx) => {
      for (const [patientId, name, monthsAgo] of [
        [overduePatient, "Pacient Uitat", 8],
        [recentPatient, "Pacient Recent", 1],
      ] as const) {
        await tx.execute(sql`
          insert into tier2.patients (id, full_name, created_by_practice_id)
          values (${patientId}, ${name}, ${practiceId})
        `);
        await tx.execute(sql`
          insert into tier2.visits
            (practice_id, patient_id, physician_id, note_template_version_id,
             status, started_at)
          values (${practiceId}, ${patientId}, ${drId}, ${versionId},
                  'confirmed', now() - make_interval(months => ${monthsAgo}))
        `);
      }
    });
    expect(practiceId && drId).toBeTruthy();
  });

  it("creates ONE recall task for the overdue patient only", async () => {
    const result = await runPatientRecall({ practiceIds: [practiceId] });
    expect(result.created).toBe(1);

    const tasks = await openRecallTasks();
    expect(tasks).toHaveLength(1);
    expect(tasks[0].patient_id).toBe(overduePatient);
    expect(tasks[0].detail.recallMonths).toBe(6);
  });

  it("a second run is a no-op while the task stays open (dedupe)", async () => {
    const result = await runPatientRecall({ practiceIds: [practiceId] });
    expect(result.created).toBe(0);
    expect(await openRecallTasks()).toHaveLength(1);
  });

  it("a resolved task makes the patient eligible again", async () => {
    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        update tier2.tasks set status = 'done'
        where practice_id = ${practiceId} and source = 'patient_recall'
      `),
    );
    const result = await runPatientRecall({ practiceIds: [practiceId] });
    expect(result.created).toBe(1);
  });

  it("recallMonthsFrom clamps and defaults", () => {
    expect(recallMonthsFrom(null)).toBe(6);
    expect(recallMonthsFrom({ recallMonths: 12 })).toBe(12);
    expect(recallMonthsFrom({ recallMonths: 0 })).toBe(1);
    expect(recallMonthsFrom({ recallMonths: 99 })).toBe(36);
    expect(recallMonthsFrom({ recallMonths: "x" })).toBe(6);
  });
});
