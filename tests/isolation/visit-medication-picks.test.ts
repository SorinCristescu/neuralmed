import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { addLineToCurrentMedicationForContext } from "@/features/scribe/server/current-medication";
import {
  addVisitPickForContext,
  listVisitPicksForContext,
  removeVisitPickForContext,
} from "@/features/scribe/server/visit-picks";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members, practices } from "@/lib/db/tier1/schema";

// 7.13 (#179) on a real database: medicines picked while recording
// (tier2.visit_medication_pick, 0141, physician-scoped RLS) and
// „adaugă și la medicația curentă” without duplicates.

async function seed(status: "in_progress" | "draft_ready" = "in_progress") {
  const s = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_vmp_${s}`, name: "Cabinet VMP", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const doc = async () =>
    (
      await db1
        .insert(members)
        .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr", specialty: "cardiologie" })
        .returning({ id: members.id })
    )[0].id;
  const docA = await doc();
  const docB = await doc();
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  const ctx = (memberId: string): PracticeContext => ({ practiceId: practice.id, memberId, isAdmin: false, clinicalRole: "physician" });
  const patientId = randomUUID();
  const visitId = randomUUID();
  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Pacient VMP', '+40741222334', ${practice.id})
    `);
    await tx.execute(sql`
      insert into tier2.visits (id, practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${visitId}, ${practice.id}, ${docA}, ${patientId}, ${ver.id}, ${status}, now())
    `);
  });
  return { practiceId: practice.id, docA, docB, patientId, visitId, ctx };
}

const line = (drug: string, dose: string | null = null) => ({ drug, dose, frequency: null, duration: null });

describe("visit medication picks (live DB)", () => {
  it("saves, dedupes, lists after a reload and soft-removes a pick", async () => {
    const s = await seed();
    const a = await addVisitPickForContext(s.ctx(s.docA), { visitId: s.visitId, line: line("Metoprolol", "50 mg") });
    expect(a).toMatchObject({ ok: true });
    const again = await addVisitPickForContext(s.ctx(s.docA), { visitId: s.visitId, line: line("metoprolol", "50 mg") });
    expect(again.ok && again.picks).toHaveLength(1);
    const listed = await listVisitPicksForContext(s.ctx(s.docA), s.visitId);
    expect(listed.map((p) => p.drug)).toEqual(["Metoprolol"]);
    const removed = await removeVisitPickForContext(s.ctx(s.docA), { visitId: s.visitId, pickId: listed[0].id });
    expect(removed.ok && removed.picks).toEqual([]);
  });

  it("another physician neither sees nor writes the picks", async () => {
    const s = await seed();
    await addVisitPickForContext(s.ctx(s.docA), { visitId: s.visitId, line: line("Metoprolol", "50 mg") });
    expect(await listVisitPicksForContext(s.ctx(s.docB), s.visitId)).toEqual([]);
    const foreign = await addVisitPickForContext(s.ctx(s.docB), { visitId: s.visitId, line: line("Concor", "5 mg") });
    expect(foreign).toMatchObject({ ok: false, error: { code: "GONE" } });
  });

  it("refuses a pick once the recording has ended", async () => {
    const s = await seed("draft_ready");
    const r = await addVisitPickForContext(s.ctx(s.docA), { visitId: s.visitId, line: line("Metoprolol", "50 mg") });
    expect(r).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });

  it("adds a line to the current medication once, even when the record names the strength", async () => {
    const s = await seed("draft_ready");
    await runWithPracticeContext(s.ctx(s.docA), (tx) =>
      tx.execute(sql`
        insert into tier2.patient_medication (patient_id, practice_id, free_text, dose, status, source, recorded_by, confirmed_by, confirmed_at)
        values (${s.patientId}, ${s.practiceId}, 'Aspenter 75 mg', '75 mg', 'active', 'prescription', ${s.docA}, ${s.docA}, now())
      `),
    );
    const dup = await addLineToCurrentMedicationForContext(s.ctx(s.docA), { visitId: s.visitId, line: line("Aspenter", "75 mg") });
    expect(dup).toMatchObject({ ok: true, added: false });
    const added = await addLineToCurrentMedicationForContext(s.ctx(s.docA), { visitId: s.visitId, line: line("Concor", "5 mg") });
    expect(added).toMatchObject({ ok: true, added: true });
  });
});
