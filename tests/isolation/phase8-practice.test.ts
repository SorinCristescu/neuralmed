import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { unbilledConfirmedVisits } from "@/features/billing/server/optimization";
import {
  listFeedbackForContext,
  pendingMilestoneForContext,
  saveFeedbackForContext,
} from "@/features/feedback/server/feedback";
import { monthlyScheduling, trendPeriod } from "@/features/reports/server/trends";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// W1 combined coverage: TASK-091 (trend aggregates), TASK-092 (unbilled
// alert never fires on billed/foreign visits), TASK-097 (milestone logic +
// one-answer-per-milestone).

const drClerk = `user_${randomUUID().slice(0, 12)}`;
const patientId = randomUUID();

let practiceId = "";
let drId = "";
let versionId = "";
let visitTypeId = "";

const drCtx = (): PracticeContext => ({
  practiceId,
  memberId: drId,
  isAdmin: false,
  clinicalRole: "physician",
});
const adminCtx = (): PracticeContext => ({
  practiceId,
  memberId: drId,
  isAdmin: true,
  clinicalRole: "physician",
});

describe("phase 8 practice subset", () => {
  it("seeds a practice with appointments and confirmed visits", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test P8",
        specialty: "general",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const [dr] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: drClerk,
        role: "physician",
        displayName: "Dr. P8",
        specialty: "general",
      })
      .returning({ id: members.id });
    drId = dr.id;

    const [template] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă P8",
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

    const [vt] = await db1
      .insert(visitTypes)
      .values({
        practiceId,
        name: "Consultație P8",
        specialty: "general",
        priceCents: 20000,
      })
      .returning({ id: visitTypes.id });
    visitTypeId = vt.id;

    await runWithPracticeContext(drCtx(), (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientId}, 'Pacient P8', ${practiceId})
      `),
    );
    expect(practiceId && drId).toBeTruthy();
  });

  it("TASK-091: monthlyScheduling groups by month with no-show counts", async () => {
    const thisMonth = new Date();
    const lastMonth = new Date(thisMonth.getFullYear(), thisMonth.getMonth() - 1, 15);
    const seed = async (startsAt: Date, status: string, hourOffset: number) => {
      const t = new Date(startsAt.getTime() + hourOffset * 3_600_000);
      await db1.insert(appointments).values({
        practiceId,
        physicianId: drId,
        visitTypeId,
        patientRef: patientId,
        startsAt: t,
        endsAt: new Date(t.getTime() + 30 * 60_000),
        status,
        channel: "staff",
      });
    };
    await seed(lastMonth, "completed", 0);
    await seed(lastMonth, "no_show", 2);
    await seed(new Date(), "booked", 26);

    const months = await monthlyScheduling(drCtx(), trendPeriod());
    // (the +26h booked appointment lies beyond the period's toIso — only
    // committed history counts in the trend)
    expect(months.length).toBeGreaterThanOrEqual(1);
    const last = months.find(
      (m) =>
        m.month ===
        `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}`,
    );
    expect(last?.total).toBe(2);
    expect(last?.noShow).toBe(1);
  });

  it("TASK-092: an unbilled confirmed visit is flagged; a billed one is not", async () => {
    // Two confirmed visits: one on an invoiced appointment, one walk-in.
    const [appt] = await db1
      .insert(appointments)
      .values({
        practiceId,
        physicianId: drId,
        visitTypeId,
        patientRef: patientId,
        startsAt: new Date(Date.now() + 50 * 3_600_000),
        endsAt: new Date(Date.now() + 50.5 * 3_600_000),
        status: "completed",
        channel: "staff",
      })
      .returning({ id: appointments.id });

    const seedConfirmed = async (appointmentId: string | null) => {
      const vid = randomUUID();
      await runWithPracticeContext(drCtx(), async (tx) => {
        await tx.execute(sql`
          insert into tier2.visits
            (id, practice_id, patient_id, physician_id, appointment_id,
             note_template_version_id, status)
          values (${vid}, ${practiceId}, ${patientId}, ${drId}, ${appointmentId},
                  ${versionId}, 'confirmed')
        `);
        await tx.execute(sql`
          insert into tier2.notes
            (visit_id, practice_id, physician_id, patient_id,
             template_version_id, fields, confirmed_by)
          values (${vid}, ${practiceId}, ${drId}, ${patientId}, ${versionId},
                  '{}'::jsonb, ${drId})
        `);
      });
      return vid;
    };
    const billedVisit = await seedConfirmed(appt.id);
    const walkinVisit = await seedConfirmed(null);

    await db1.execute(sql`
      insert into tier1.invoices
        (practice_id, appointment_id, patient_ref, number, seq, status, lines, total_cents)
      values (${practiceId}, ${appt.id}, ${patientId}, 'P8-0001', 1, 'issued', '[]'::jsonb, 20000)
    `);

    const flagged = await unbilledConfirmedVisits(adminCtx(), {
      isAdmin: true,
      physicianId: drId,
    });
    const ids = flagged.map((f) => f.visitId);
    expect(ids).toContain(walkinVisit);
    expect(ids).not.toContain(billedVisit);
    const walkin = flagged.find((f) => f.visitId === walkinVisit);
    expect(walkin?.visitTypeName).toBeNull();
    expect(walkin?.physicianName).toBe("Dr. P8");
  });

  it("TASK-097: milestone logic follows practice age; one answer per milestone", async () => {
    // Fresh practice → nothing pending.
    expect(await pendingMilestoneForContext(drCtx())).toBeNull();

    // Age the practice past day 30.
    await db1.execute(sql`
      update tier1.practices
      set created_at = now() - interval '40 days'
      where id = ${practiceId}
    `);
    expect(await pendingMilestoneForContext(drCtx())).toBe("day30");

    const saved = await saveFeedbackForContext(drCtx(), {
      milestone: "day30",
      score: 5,
      answers: { keeps: "Schițele notelor", missing: "Nimic", referral: true },
    });
    expect(saved.ok).toBe(true);
    expect(await pendingMilestoneForContext(drCtx())).toBeNull();

    // Past day 90 → the day90 prompt appears even though day30 was answered.
    await db1.execute(sql`
      update tier1.practices
      set created_at = now() - interval '100 days'
      where id = ${practiceId}
    `);
    expect(await pendingMilestoneForContext(drCtx())).toBe("day90");

    // Admin list shows the stored answer with the member's name.
    const list = await listFeedbackForContext(adminCtx());
    expect(list).toHaveLength(1);
    expect(list[0].memberName).toBe("Dr. P8");
    expect(list[0].answers.referral).toBe(true);
  });

  it("cleanup guard: score bounds enforced", async () => {
    const bad = await saveFeedbackForContext(drCtx(), {
      milestone: "day90",
      score: 9,
      answers: { keeps: "", missing: "", referral: false },
    });
    expect(bad.ok).toBe(false);
  });
});
