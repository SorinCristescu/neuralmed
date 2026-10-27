import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  listFollowupTemplates,
  scheduleFollowupForContext,
} from "@/features/followup/server/followups";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, practices } from "@/lib/db/tier1/schema";

// TASK-060 (CI-blocking, live DB): scheduling a follow-up from the
// confirmation screen creates a scheduled tier2.followups row, only for the
// physician's own CONFIRMED visit, only from a published followup-kind
// template.

const FOLLOWUP_SCHEMA = {
  title: "Urmărire",
  locale: "ro",
  fields: [{ key: "stare", label: "Cum vă simțiți?", type: "text", required: true }],
};

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const physicianId = randomUUID();
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_fu_${suffix}`, name: "Cabinet Followup", specialty: "cardiologie" })
    .returning({ id: practices.id });

  // A published followup-kind template + a note template for the visit.
  const [fuTmpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "followup",
      name: "Urmărire cardiologie",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [fuVer] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: fuTmpl.id, version: 1, schema: FOLLOWUP_SCHEMA, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  const [noteTmpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "clinical_note",
      name: "Notă",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [noteVer] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: noteTmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });

  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };
  const mkVisit = async (status: string) =>
    runWithPracticeContext(ctx, async (tx) => {
      const pid = randomUUID();
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${pid}, 'Pacient FU', ${practice.id})
      `);
      const [v] = (await tx.execute(sql`
        insert into tier2.visits
          (practice_id, physician_id, patient_id, note_template_version_id,
           status, started_at)
        values (${practice.id}, ${physicianId}, ${pid}, ${noteVer.id}, ${status}, now())
        returning id
      `)) as unknown as { id: string }[];
      return { visitId: v.id, patientId: pid };
    });

  const confirmed = await mkVisit("confirmed");
  const inProgress = await mkVisit("in_progress");
  return { practiceId: practice.id, ctx, fuTemplateId: fuTmpl.id, fuVersionId: fuVer.id, confirmed, inProgress };
}

const readFollowups = (ctx: PracticeContext, visitId: string) =>
  runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select template_version_id, status, scheduled_at, patient_id
      from tier2.followups where visit_id = ${visitId}
    `)) as unknown as {
      template_version_id: string;
      status: string;
      scheduled_at: string;
      patient_id: string;
    }[],
  );

describe("follow-up scheduling (TASK-060)", () => {
  it("lists only published followup-kind templates for the practice", async () => {
    const s = await seed();
    const list = await listFollowupTemplates(s.practiceId);
    expect(list.map((t) => t.id)).toEqual([s.fuTemplateId]); // not the note template
  });

  it("schedules a follow-up for the physician's confirmed visit", async () => {
    const s = await seed();
    const before = Date.now();
    const result = await scheduleFollowupForContext(s.ctx, {
      visitId: s.confirmed.visitId,
      templateId: s.fuTemplateId,
      days: 7,
    });
    expect(result.ok).toBe(true);

    const rows = await readFollowups(s.ctx, s.confirmed.visitId);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("scheduled");
    expect(rows[0].template_version_id).toBe(s.fuVersionId);
    expect(rows[0].patient_id).toBe(s.confirmed.patientId);
    // ~7 days out (allow a wide window for clock/exec latency).
    const delta = new Date(rows[0].scheduled_at).getTime() - before;
    expect(delta).toBeGreaterThan(6.5 * 86_400_000);
    expect(delta).toBeLessThan(7.5 * 86_400_000);
  });

  it("refuses a visit that is not confirmed (nothing scheduled)", async () => {
    const s = await seed();
    const result = await scheduleFollowupForContext(s.ctx, {
      visitId: s.inProgress.visitId,
      templateId: s.fuTemplateId,
      days: 7,
    });
    expect(result).toEqual({ ok: false, reason: "visit_not_confirmed" });
    expect(await readFollowups(s.ctx, s.inProgress.visitId)).toHaveLength(0);
  });

  it("refuses an unknown / foreign template", async () => {
    const s = await seed();
    const result = await scheduleFollowupForContext(s.ctx, {
      visitId: s.confirmed.visitId,
      templateId: randomUUID(),
      days: 7,
    });
    expect(result).toEqual({ ok: false, reason: "no_template" });
  });

  it("another physician cannot schedule on this visit (RLS-scoped)", async () => {
    const s = await seed();
    const otherCtx: PracticeContext = { ...s.ctx, memberId: randomUUID() };
    const result = await scheduleFollowupForContext(otherCtx, {
      visitId: s.confirmed.visitId,
      templateId: s.fuTemplateId,
      days: 7,
    });
    // The visit isn't visible to the other physician → treated as not confirmed.
    expect(result).toEqual({ ok: false, reason: "visit_not_confirmed" });
    expect(await readFollowups(s.ctx, s.confirmed.visitId)).toHaveLength(0);
  });
});
