import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";
import { getReviewQueueForContext } from "@/features/scribe/server/queue";

// TASK-043 (US-006, CI-blocking against the live DB): the physician's
// draft_ready queue is oldest-first, physician-scoped, and excludes
// non-draft_ready visits — through the REAL access path.

const SCHEMA = {
  title: "Notă coadă",
  locale: "ro",
  fields: [{ key: "motiv", label: "Motiv", type: "text", required: true }],
};

const EMPTY_FIELDS = {
  motiv: { value: "x", confidence: 0.9, evidence: null, status: "pending" },
};

async function seedPractice() {
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_q_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Coadă",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const [template] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "clinical_note",
      name: "Consult cardiologic",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [version] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: template.id, version: 1, schema: SCHEMA })
    .returning({ id: formTemplateVersions.id });
  return { practiceId: practice.id, versionId: version.id };
}

async function seedVisit(
  ctx: PracticeContext,
  versionId: string,
  status: string,
  readyAt: string,
): Promise<string> {
  const patientId = randomUUID();
  // draft_ready visits carry draft_ready_at; others leave it null (and a
  // late updated_at, to prove ordering ignores updated_at for the queue).
  const draftReadyAt = status === "draft_ready" ? readyAt : null;
  return runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, ${"Pacient " + readyAt}, ${ctx.practiceId})
    `);
    const rows = (await tx.execute(sql`
      insert into tier2.visits
        (practice_id, physician_id, patient_id, note_template_version_id,
         status, draft_ready_at, updated_at)
      values (${ctx.practiceId}, ${ctx.memberId}, ${patientId}, ${versionId},
              ${status}, ${draftReadyAt}, now())
      returning id
    `)) as unknown as { id: string }[];
    const visit = rows[0].id;
    if (status === "draft_ready") {
      await tx.execute(sql`
        insert into tier2.note_drafts (visit_id, practice_id, physician_id, fields)
        values (${visit}, ${ctx.practiceId}, ${ctx.memberId}, ${JSON.stringify(EMPTY_FIELDS)}::jsonb)
      `);
    }
    return visit;
  });
}

describe("scribe review queue", () => {
  it("returns draft_ready visits oldest-first with the note-type name", async () => {
    const { practiceId, versionId } = await seedPractice();
    const drId = randomUUID();
    const ctx: PracticeContext = {
      practiceId,
      memberId: drId,
      isAdmin: false,
      clinicalRole: "physician",
    };

    // Two draft_ready (different ages) + one confirmed + one in_progress.
    const older = await seedVisit(ctx, versionId, "draft_ready", "2026-07-07T09:00:00Z");
    const newer = await seedVisit(ctx, versionId, "draft_ready", "2026-07-07T11:00:00Z");
    await seedVisit(ctx, versionId, "confirmed", "2026-07-07T08:00:00Z");
    await seedVisit(ctx, versionId, "in_progress", "2026-07-07T10:00:00Z");

    const { items } = await getReviewQueueForContext(ctx);
    expect(items.map((i) => i.visitId)).toEqual([older, newer]); // oldest-first
    expect(items[0].formName).toBe("Consult cardiologic");
    expect(items[0].patientName).toContain("Pacient");
  });

  it("is physician-scoped — another physician sees none of them", async () => {
    const { practiceId, versionId } = await seedPractice();
    const drA: PracticeContext = {
      practiceId,
      memberId: randomUUID(),
      isAdmin: false,
      clinicalRole: "physician",
    };
    await seedVisit(drA, versionId, "draft_ready", "2026-07-07T09:00:00Z");

    const drB: PracticeContext = {
      practiceId,
      memberId: randomUUID(),
      isAdmin: false,
      clinicalRole: "physician",
    };
    const { items } = await getReviewQueueForContext(drB);
    expect(items).toEqual([]);
  });
});
