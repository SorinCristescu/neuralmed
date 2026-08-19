import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { bindFollowupResponse } from "@/features/reception/server/conversation";
import type { OutboundTransport } from "@/features/reception/server/messages";
import { sendDueFollowups } from "@/inngest/send-followups";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  formTemplateVersions,
  formTemplates,
  practices,
} from "@/lib/db/tier1/schema";

// TASK-061 (CI-blocking, live DB): the send cron claims due follow-ups and
// sends the quick-reply message exactly once; an inbound reply binds to the
// live follow-up (structured for a button, free text otherwise), flips it to
// 'responded', and creates NO task. Scoped to this seed's phone.

function collector() {
  const sent: { to: string; body: string }[] = [];
  const transport: OutboundTransport = async (input) => {
    sent.push({ to: input.to, body: input.body });
    return { sid: `SMfu${sent.length}` };
  };
  return { sent, transport };
}

const FU_SCHEMA = {
  title: "Urmărire",
  locale: "ro",
  fields: [
    { key: "stare", label: "Cum vă simțiți după consultație?", type: "text", required: true },
  ],
};

async function seed(phone: string) {
  const suffix = randomUUID().slice(0, 12);
  const physicianId = randomUUID();
  const patientId = randomUUID();
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_fuc_${suffix}`,
      name: "Cabinet FU Cron",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    // A REGISTERED WhatsApp sender, because this suite asserts WhatsApp
    // delivery. The fixture used to set only twilioNumber — modelling a
    // cabinet that has no WhatsApp channel — and the cron sent anyway by
    // falling back to the voice number, which live Twilio rejects with 63007.
    whatsappSenderId: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "followup", name: "Urmărire", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: FU_SCHEMA, publishedAt: new Date() })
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
  const visitId = await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Pacient FUC', ${phone}, ${practice.id})
    `);
    const [v] = (await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${physicianId}, ${patientId}, ${noteVer.id}, 'confirmed', now())
      returning id
    `)) as unknown as { id: string }[];
    return v.id;
  });

  return { practiceId: practice.id, ctx, physicianId, patientId, visitId, versionId: ver.id };
}

// Schedule a follow-up already due (scheduled_at in the past).
async function scheduleDue(s: Awaited<ReturnType<typeof seed>>) {
  return runWithPracticeContext(s.ctx, async (tx) => {
    const [f] = (await tx.execute(sql`
      insert into tier2.followups
        (visit_id, patient_id, physician_id, practice_id, template_version_id, scheduled_at)
      values (${s.visitId}, ${s.patientId}, ${s.physicianId}, ${s.practiceId},
              ${s.versionId}, now() - interval '1 hour')
      returning id
    `)) as unknown as { id: string }[];
    return f.id;
  });
}

const readFollowup = (ctx: PracticeContext, id: string) =>
  runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select status, sent_at, response from tier2.followups where id = ${id}
    `)) as unknown as { status: string; sent_at: string | null; response: unknown }[],
  );

const openTaskCount = (ctx: PracticeContext) =>
  runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select count(*)::int as n from tier2.tasks
      where practice_id = ${ctx.practiceId} and status = 'open'
    `)) as unknown as { n: number }[],
  );

describe("send-followups cron + response routing (TASK-061)", () => {
  it("claims a due follow-up, sends the quick-reply message once", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed(phone);
    const fid = await scheduleDue(s);
    const { sent, transport } = collector();

    const r1 = await sendDueFollowups({ transport, practiceIds: [s.practiceId] });
    expect(r1.sent).toBeGreaterThanOrEqual(1);
    const mine = sent.filter((m) => m.to === phone);
    expect(mine).toHaveLength(1);
    expect(mine[0].body).toContain("Cum vă simțiți");
    expect(mine[0].body).toContain("1 —");
    expect(mine[0].body).toContain("2 —");

    const rows = await readFollowup(s.ctx, fid);
    expect(rows[0].status).toBe("sent");
    expect(rows[0].sent_at).not.toBeNull();

    // Re-run: claim-first means nothing new for this follow-up.
    await sendDueFollowups({ transport, practiceIds: [s.practiceId] });
    expect(sent.filter((m) => m.to === phone)).toHaveLength(1);
  });

  it("a quick-reply button logs a STRUCTURED response, flips to responded, no task", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed(phone);
    const fid = await scheduleDue(s);
    await sendDueFollowups({ transport: collector().transport, practiceIds: [s.practiceId] });

    const routed = await bindFollowupResponse({
      practiceId: s.practiceId,
      patientPhone: phone,
      body: "1", // the "Mă simt bine" quick reply
    });
    expect(routed).toEqual({ matched: true, followupId: fid, structured: true });

    const rows = await readFollowup(s.ctx, fid);
    expect(rows[0].status).toBe("responded");
    expect(rows[0].response).toEqual({ choice: "well" });
    // The webhook path creates no task — classification (TASK-062) does.
    expect((await openTaskCount(s.ctx))[0].n).toBe(0);
  });

  it("free text logs a freeText response for downstream classification", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed(phone);
    const fid = await scheduleDue(s);
    await sendDueFollowups({ transport: collector().transport, practiceIds: [s.practiceId] });

    const routed = await bindFollowupResponse({
      practiceId: s.practiceId,
      patientPhone: phone,
      body: "Mă doare capul de ieri",
    });
    expect(routed).toEqual({ matched: true, followupId: fid, structured: false });
    const rows = await readFollowup(s.ctx, fid);
    expect(rows[0].response).toEqual({ freeText: "Mă doare capul de ieri" });
  });

  it("a reply with no live follow-up does not match (falls through to reception)", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed(phone); // seeded but never scheduled/sent
    const routed = await bindFollowupResponse({
      practiceId: s.practiceId,
      patientPhone: phone,
      body: "1",
    });
    expect(routed).toEqual({ matched: false });
  });

  it("a second reply after responding does not re-match (single live follow-up)", async () => {
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const s = await seed(phone);
    await scheduleDue(s);
    await sendDueFollowups({ transport: collector().transport, practiceIds: [s.practiceId] });
    const first = await bindFollowupResponse({ practiceId: s.practiceId, patientPhone: phone, body: "2" });
    expect(first.matched).toBe(true);
    const second = await bindFollowupResponse({ practiceId: s.practiceId, patientPhone: phone, body: "1" });
    expect(second).toEqual({ matched: false });
  });
});
