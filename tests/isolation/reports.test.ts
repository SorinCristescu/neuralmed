import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  clinicalActivity,
  extractionQuality,
} from "@/features/reports/server/reports";
import { schedulingReport } from "@/features/reports/server/operational";
import { aiSeries, receptionSeries, schedulingSeries } from "@/features/reports/server/series";
import { accessLogReport, consentsReport } from "@/features/reports/server/compliance";
import {
  monthlyEmailBody,
  monthlyFigures,
  runMonthlyReport,
} from "@/inngest/monthly-report";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// TASK-069/070/071 (CI-blocking, live DB). THE clinical verify: physician A
// cannot see physician B's numbers EVEN AS ADMIN — clinical scoping is
// ctx.memberId, isAdmin is ignored. Plus the operational/financial/
// compliance role scoping and the monthly job against a fake sender.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_rep_${suffix}`,
      name: "Cabinet Rapoarte",
      specialty: "cardiologie",
      contactEmail: `admin_${suffix}@example.com`,
    })
    .returning({ id: practices.id });
  const mkDoc = async (name: string) => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: name })
      .returning({ id: members.id });
    return m.id;
  };
  const docA = await mkDoc("Dr. RA");
  const docB = await mkDoc("Dr. RB");
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consult raport", specialty: "cardiologie", durationMin: 30, priceCents: 15000 })
    .returning({ id: visitTypes.id });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });

  const ctx = (memberId: string, isAdmin = false): PracticeContext => ({
    practiceId: practice.id,
    memberId,
    isAdmin,
    clinicalRole: "physician",
  });

  // docA: two visits this month — one confirmed w/ note (+unchanged draft),
  // one confirmed w/ significantly-edited draft. docB: nothing clinical.
  const patientId = randomUUID();
  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, 'Pacient Raport', ${practice.id})
    `);
    await tx.execute(sql`
      insert into tier2.consents (patient_id, practice_id, kind, granted_at, method)
      values (${patientId}, ${practice.id}, 'audio_recording', now(), 'in_office')
    `);
    const mkVisit = async (editDistance: object) => {
      const [v] = (await tx.execute(sql`
        insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
        values (${practice.id}, ${docA}, ${patientId}, ${ver.id}, 'confirmed', now() - interval '2 hours')
        returning id
      `)) as unknown as { id: string }[];
      await tx.execute(sql`
        insert into tier2.notes (visit_id, practice_id, physician_id, patient_id, template_version_id, fields, icd10_codes, confirmed_by, confirmed_at)
        values (${v.id}, ${practice.id}, ${docA}, ${patientId}, ${ver.id}, '{}'::jsonb, '{}', ${docA}, now() - interval '90 minutes')
      `);
      await tx.execute(sql`
        insert into tier2.note_drafts (visit_id, practice_id, physician_id, edit_distance)
        values (${v.id}, ${practice.id}, ${docA}, ${JSON.stringify(editDistance)}::jsonb)
      `);
    };
    await mkVisit({ fields: {}, aggregate: { distance: 0, aiLength: 100, finalLength: 100 } });
    await mkVisit({ fields: {}, aggregate: { distance: 50, aiLength: 100, finalLength: 90 } });
  });

  // Appointments this month: docA booked+no_show (staff), docB booked
  // (an old WhatsApp booking); one cancelled.
  const mkAppt = async (physicianId: string, hoursAhead: number, status: string, channel: string) => {
    const startsAt = new Date(Date.now() + hoursAhead * 3600_000);
    const [a] = await db1
      .insert(appointments)
      .values({
        practiceId: practice.id,
        physicianId,
        visitTypeId: vt.id,
        patientRef: randomUUID(),
        startsAt,
        endsAt: new Date(startsAt.getTime() + 1800_000),
        status,
        channel,
        // 'whatsapp' is history (0119): only rows created before WhatsApp
        // went may carry it.
        ...(channel === "whatsapp" ? { createdAt: new Date("2026-10-01T09:00:00Z") } : {}),
      })
      .returning({ id: appointments.id });
    return a.id;
  };
  await mkAppt(docA, 1, "no_show", "staff");
  await mkAppt(docA, 3, "booked", "staff");
  await mkAppt(docB, 5, "booked", "whatsapp");
  await mkAppt(docB, 7, "cancelled", "whatsapp");

  return { practiceId: practice.id, docA, docB, ctx };
}

describe("phase-5 reports (TASK-069/070/071)", () => {
  it("clinical numbers are the physician's OWN — even an admin colleague sees zero", async () => {
    const s = await seed();
    const mine = await clinicalActivity(s.ctx(s.docA), monthPeriod());
    expect(mine.totalVisits).toBe(2);
    expect(mine.confirmedVisits).toBe(2);
    expect(mine.avgDocumentationMin).toBeGreaterThan(0);

    // Dr. B WITH isAdmin=true: clinical scoping ignores the admin flag.
    const theirs = await clinicalActivity(s.ctx(s.docB, true), monthPeriod());
    expect(theirs.totalVisits).toBe(0);
    expect(theirs.confirmedVisits).toBe(0);
  });

  it("extraction quality classifies unchanged vs significantly edited", async () => {
    const s = await seed();
    const q = await extractionQuality(s.ctx(s.docA), monthPeriod());
    expect(q.drafts).toBe(2);
    expect(q.unchangedPct).toBe(50);
    expect(q.significantlyEditedPct).toBe(50); // 50/100 = 0.5 > 0.3
    expect(q.lightlyEditedPct).toBe(0);
    expect((await extractionQuality(s.ctx(s.docB, true), monthPeriod())).drafts).toBe(0);
  });

  it("scheduling report aggregates volume, no-show rate, channel mix", async () => {
    const s = await seed();
    const rep = await schedulingReport(s.ctx(s.docA), monthAroundNow());
    expect(rep.total).toBe(4);
    expect(rep.noShow).toBe(1);
    expect(rep.cancelled).toBe(1);
    expect(rep.noShowRatePct).toBeCloseTo(33.3, 0);
    const channels = Object.fromEntries(rep.byChannel.map((c) => [c.channel, c.count]));
    expect(channels.staff).toBe(2);
    expect(channels.whatsapp).toBe(2);

    // 7.11: a physician's export is their own appointments only.
    const own = await schedulingReport(s.ctx(s.docA), monthAroundNow(), s.docA);
    expect(own.total).toBe(2);
    expect(own.noShow).toBe(1);
  });

  // «Canale de programare»: each appointment Canal lands in its own bar. The
  // Recepția AI is the phone only (7.11): the old WhatsApp bookings count as
  // «Manual»; the patients who walk in (Venit direct, #10) get their own bar.
  it("the channel series counts phone, direct and staff apart", async () => {
    const s = await seed();
    const [vt] = (await db1.execute(sql`
      select id from tier1.visit_types where practice_id = ${s.practiceId} limit 1
    `)) as unknown as { id: string }[];
    for (const [hours, channel] of [[9, "phone_ai"], [11, "direct"], [13, "portal"]] as const) {
      const startsAt = new Date(Date.now() + hours * 3600_000);
      await db1.insert(appointments).values({
        practiceId: s.practiceId,
        physicianId: s.docA,
        visitTypeId: vt.id,
        patientRef: randomUUID(),
        startsAt,
        endsAt: new Date(startsAt.getTime() + 1800_000),
        status: "booked",
        channel,
      });
    }
    const points = await schedulingSeries(s.ctx(s.docA, true), {
      fromIso: new Date(Date.now() - 86_400_000).toISOString(),
      toIso: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      bucket: "month",
    });
    const sum = (k: "phone" | "portal" | "direct" | "manual") =>
      points.reduce((n, p) => n + p[k], 0);
    expect(sum("phone")).toBe(1);
    expect(sum("portal")).toBe(1);
    expect(sum("direct")).toBe(1);
    expect(sum("manual")).toBe(4); // 2 staff + 2 old WhatsApp
  });

  // 7.11: the doctor's assistant apart from the Recepția AI; the cabinet's AI
  // usage for the administrator only; the Recepția AI's calls only.
  it("AI usage splits the assistant from the Recepția AI, and stays the administrator's", async () => {
    const s = await seed();
    for (const task of ["assistant", "assistant_escalated", "chat", "chat", "chat_escalated", "extract"]) {
      await db1.execute(sql`
        insert into tier1.ai_usage (practice_id, task, model, input_tokens, output_tokens)
        values (${s.practiceId}, ${task}, 'test-model', 10, 5)
      `);
    }
    const f = {
      fromIso: new Date(Date.now() - 86_400_000).toISOString(),
      toIso: new Date(Date.now() + 86_400_000).toISOString(),
      bucket: "month" as const,
    };
    const cabinet = await aiSeries(s.ctx(s.docA, true), f, "cabinet");
    const total = (k: "assistant" | "reception" | "extract" | "tokens") => cabinet.reduce((n, p) => n + p[k], 0);
    expect(total("assistant")).toBe(2);
    expect(total("reception")).toBe(3);
    expect(total("extract")).toBe(1);
    expect(total("tokens")).toBe(90);

    const own = await aiSeries(s.ctx(s.docA), { ...f, physicianId: s.docA }, "own");
    expect(own.reduce((n, p) => n + p.assistant + p.reception + p.extract + p.tokens, 0)).toBe(0);
  });

  it("the Recepția AI series counts phone calls only", async () => {
    const s = await seed();
    for (const channel of ["voice", "voice", "whatsapp"]) {
      // 'whatsapp' is history (0119): only a row created before it went.
      const createdAt = channel === "whatsapp" ? "2026-10-01T09:00:00Z" : new Date().toISOString();
      await db1.execute(sql`
        insert into tier1.reception_session (practice_id, channel, from_hash, channel_ref, outcome, created_at)
        values (${s.practiceId}, ${channel}, 'h', ${randomUUID()}, 'booked', ${createdAt}::timestamptz)
      `);
    }
    const points = await receptionSeries(s.ctx(s.docA, true), {
      fromIso: new Date(Date.now() - 86_400_000).toISOString(),
      toIso: new Date(Date.now() + 86_400_000).toISOString(),
      bucket: "month",
    });
    expect(points.reduce((n, p) => n + p.sessions, 0)).toBe(2);
  });

  it("access log: a physician sees only their own actor rows; admin sees all; consents list", async () => {
    const s = await seed();
    // Seeding uses the UNAUDITED test primitive, so no audit rows exist yet.
    // One audited read per physician creates each actor's rows.
    await clinicalActivity(s.ctx(s.docA), monthPeriod());
    await clinicalActivity(s.ctx(s.docB), monthPeriod());

    const asAdmin = await accessLogReport(
      s.ctx(s.docA, true),
      { isAdmin: true, physicianId: s.docA },
      monthAroundNow(),
    );
    const actors = new Set(asAdmin.map((r) => r.actor));
    expect(actors.has("Dr. RA")).toBe(true);
    expect(actors.has("Dr. RB")).toBe(true);

    const asDocB = await accessLogReport(
      s.ctx(s.docB),
      { isAdmin: false, physicianId: s.docB },
      monthAroundNow(),
    );
    expect(asDocB.length).toBeGreaterThan(0);
    expect(new Set(asDocB.map((r) => r.actor))).toEqual(new Set(["Dr. RB"]));

    const consents = await consentsReport(s.ctx(s.docA, true));
    expect(consents.some((c) => c.patientName === "Pacient Raport" && c.kind === "audio_recording")).toBe(true);
  });

  it("monthly job: previous-month tier1 figures emailed to the practice contact", async () => {
    const s = await seed();
    // Place an appointment in the PREVIOUS month.
    const prev = new Date();
    prev.setMonth(prev.getMonth() - 1, 15);
    await db1
      .insert(appointments)
      .values({
        practiceId: s.practiceId,
        physicianId: s.docA,
        visitTypeId: (
          await db1.select({ id: visitTypes.id }).from(visitTypes).where(sql`practice_id = ${s.practiceId}`)
        )[0].id,
        patientRef: randomUUID(),
        startsAt: prev,
        endsAt: new Date(prev.getTime() + 1800_000),
        status: "completed",
        channel: "staff",
      })
      .returning({ id: appointments.id });

    const figures = await monthlyFigures(s.practiceId, new Date(prev.getFullYear(), prev.getMonth(), 1));
    expect(figures.appointments).toBe(1);

    const sent: { to: string; subject: string; text: string }[] = [];
    const result = await runMonthlyReport(new Date(), {
      practiceIds: [s.practiceId],
      sender: async (input) => {
        sent.push(input);
        return true;
      },
    });
    expect(result.emailed).toBe(1);
    expect(sent[0].to).toContain("admin_");
    expect(sent[0].subject).toContain(figures.month);
    expect(sent[0].text).toContain("Programări: 1");
    expect(sent[0].text).toContain("150 RON");
    expect(monthlyEmailBody("X", figures)).not.toMatch(/pacient/i); // no PHI, ever
  });
});

function monthPeriod() {
  const now = new Date();
  return {
    fromIso: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
    toIso: now.toISOString(),
  };
}

// Appointments in the seed are a few hours AHEAD of now — widen the window.
function monthAroundNow() {
  return {
    fromIso: new Date(Date.now() - 30 * 86_400_000).toISOString(),
    toIso: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  };
}
