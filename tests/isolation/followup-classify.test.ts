import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { classifyFollowupResponse } from "@/inngest/classify-followup-response";
import type { FollowupClass } from "@/lib/ai/prompts/classification";
import type { runClaude } from "@/lib/ai/client";
import type { OutboundTransport } from "@/features/reception/server/messages";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  formTemplateVersions,
  formTemplates,
  practices,
} from "@/lib/db/tier1/schema";

// TASK-062 (CI-blocking, live DB): classification routes a follow-up
// response into stable / needs_attention / urgent with the correct side
// effects — no task for stable, a physician task otherwise, and a 112
// template for urgent. The model is faked; the deterministic structured-map
// and status transitions are exercised for real.

// Fake Claude returning a classify_followup tool call.
const fakeClassifier =
  (cls: FollowupClass): typeof runClaude =>
  async () =>
    ({
      content: [
        { type: "tool_use", id: "t", name: "classify_followup", input: { classification: cls } },
      ],
    }) as unknown as Awaited<ReturnType<typeof runClaude>>;

function collector() {
  const sent: { to: string; body: string }[] = [];
  const transport: OutboundTransport = async (input) => {
    sent.push({ to: input.to, body: input.body });
    return { sid: `SMcl${sent.length}` };
  };
  return { sent, transport };
}

async function seed(response: Record<string, unknown>, phone: string) {
  const suffix = randomUUID().slice(0, 12);
  const physicianId = randomUUID();
  const patientId = randomUUID();
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_cl_${suffix}`,
      name: "Cabinet Classify",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "followup", name: "U", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({
      templateId: tmpl.id,
      version: 1,
      schema: { title: "U", locale: "ro", fields: [{ key: "s", label: "Cum vă simțiți?", type: "text", required: true }] },
      publishedAt: new Date(),
    })
    .returning({ id: formTemplateVersions.id });
  const [noteTmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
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
  const followupId = await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Pacient CL', ${phone}, ${practice.id})
    `);
    const [v] = (await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${physicianId}, ${patientId}, ${noteVer.id}, 'confirmed', now())
      returning id
    `)) as unknown as { id: string }[];
    const [f] = (await tx.execute(sql`
      insert into tier2.followups
        (visit_id, patient_id, physician_id, practice_id, template_version_id,
         scheduled_at, sent_at, status, response)
      values (${v.id}, ${patientId}, ${physicianId}, ${practice.id}, ${ver.id},
              now() - interval '1 day', now() - interval '1 hour', 'responded',
              ${JSON.stringify(response)}::jsonb)
      returning id
    `)) as unknown as { id: string }[];
    return f.id;
  });

  return { practiceId: practice.id, ctx, physicianId, patientId, followupId, phone };
}

const readFollowup = (ctx: PracticeContext, id: string) =>
  runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select classification, status from tier2.followups where id = ${id}
    `)) as unknown as { classification: string | null; status: string }[],
  );

const physicianTasks = (ctx: PracticeContext, physicianId: string) =>
  runWithPracticeContext(
    { ...ctx, memberId: physicianId },
    async (tx) =>
      (await tx.execute(sql`
        select source, physician_id, detail, status from tier2.tasks
        where practice_id = ${ctx.practiceId} and assignee_role = 'physician'
      `)) as unknown as {
        source: string;
        physician_id: string;
        detail: Record<string, unknown>;
        status: string;
      }[],
  );

describe("classify-followup-response (TASK-062)", () => {
  it("structured 'well' → stable, closed, NO task", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed({ choice: "well" }, phone);
    const { sent, transport } = collector();
    const r = await classifyFollowupResponse(
      { followupId: s.followupId, practiceId: s.practiceId },
      { runClaudeFn: fakeClassifier("stable"), transport },
    );
    expect(r).toEqual({ ok: true, classification: "stable", taskCreated: false, emergencySent: false });
    expect((await readFollowup(s.ctx, s.followupId))[0]).toEqual({ classification: "stable", status: "closed" });
    expect(await physicianTasks(s.ctx, s.physicianId)).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("structured 'needs_help' → needs_attention, escalated, physician task (no LLM)", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed({ choice: "needs_help" }, phone);
    const { sent, transport } = collector();
    // The classifier must NOT be consulted for a structured reply — pass one
    // that would mislabel it stable to prove the structured map wins.
    const r = await classifyFollowupResponse(
      { followupId: s.followupId, practiceId: s.practiceId },
      { runClaudeFn: fakeClassifier("stable"), transport },
    );
    expect(r.ok && r.classification).toBe("needs_attention");
    expect((await readFollowup(s.ctx, s.followupId))[0].status).toBe("escalated");
    const tasks = await physicianTasks(s.ctx, s.physicianId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].source).toBe("followup_attention");
    expect(tasks[0].physician_id).toBe(s.physicianId);
    expect(sent).toHaveLength(0); // only urgent sends the 112 template
  });

  it("free-text classified urgent → escalated, high-priority task + 112 template", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed({ freeText: "am dureri mari în piept și nu pot respira" }, phone);
    const { sent, transport } = collector();
    const r = await classifyFollowupResponse(
      { followupId: s.followupId, practiceId: s.practiceId },
      { runClaudeFn: fakeClassifier("urgent"), transport },
    );
    expect(r).toMatchObject({ ok: true, classification: "urgent", taskCreated: true, emergencySent: true });
    expect((await readFollowup(s.ctx, s.followupId))[0].status).toBe("escalated");
    const tasks = await physicianTasks(s.ctx, s.physicianId);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].source).toBe("followup_urgent");
    expect(tasks[0].detail.priority).toBe("high");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(phone);
    expect(sent[0].body).toContain("112");
  });

  it("free-text classified stable → closed, no task, no send", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed({ freeText: "totul e bine, mulțumesc" }, phone);
    const { sent, transport } = collector();
    const r = await classifyFollowupResponse(
      { followupId: s.followupId, practiceId: s.practiceId },
      { runClaudeFn: fakeClassifier("stable"), transport },
    );
    expect(r).toEqual({ ok: true, classification: "stable", taskCreated: false, emergencySent: false });
    expect(await physicianTasks(s.ctx, s.physicianId)).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("a re-run after classification is a no-op (already_classified)", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed({ choice: "well" }, phone);
    const { transport } = collector();
    await classifyFollowupResponse(
      { followupId: s.followupId, practiceId: s.practiceId },
      { runClaudeFn: fakeClassifier("stable"), transport },
    );
    const again = await classifyFollowupResponse(
      { followupId: s.followupId, practiceId: s.practiceId },
      { runClaudeFn: fakeClassifier("stable"), transport },
    );
    expect(again).toEqual({ ok: false, reason: "already_classified" });
  });
});
