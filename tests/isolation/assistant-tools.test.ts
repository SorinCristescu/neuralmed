import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import {
  findOwnPatient,
  getBillingStatus,
  getCabinetInfo,
  getFollowupsDue,
  getFreeSlots,
  getMyActivityStats,
  getPatientAppointments,
  getPatientLabs,
  getPatientSummary,
  getPendingReviews,
  getRecallList,
  getSchedule,
  getVisitTypesInfo,
} from "@/features/assistant/server/tools.read";
import type { runClaude } from "@/lib/ai/client";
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

// TASK-100 (CI-blocking, live DB): every read tool returns ONLY the calling
// physician's data — a same-practice colleague sees none of it. Plus one
// scripted agent turn proving the tool loop end-to-end without a real model.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_at_${suffix}`, name: "Cabinet AT", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mkDoc = async (name: string) => {
    const [m] = await db1
      .insert(members)
      // specialty matches the visit type: the slots engine only pairs a
      // physician with visit types of their own specialty.
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: name, specialty: "cardiologie" })
      .returning({ id: members.id });
    return m.id;
  };
  const docA = await mkDoc("Dr. A");
  const docB = await mkDoc("Dr. B");
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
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

  // A's world: an appointment today, a patient with a confirmed visit (this
  // month) + an OLD visit patient (recall), a followup, an issued invoice, a
  // draft_ready visit (pending review).
  const patientA = randomUUID();
  const recallPatient = randomUUID();
  const startsAt = new Date(Date.now() + 2 * 3600_000);
  const [appt] = await db1
    .insert(appointments)
    .values({
      practiceId: practice.id,
      physicianId: docA,
      visitTypeId: vt.id,
      patientRef: patientA,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 1800_000),
      status: "booked",
      channel: "staff",
    })
    .returning({ id: appointments.id });

  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientA}, 'Ana Popescu AT', ${practice.id}),
             (${recallPatient}, 'Ion Vechi AT', ${practice.id})
    `);
    // Confirmed visit this month for Ana (activity + summary source).
    const [v1] = (await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${docA}, ${patientA}, ${ver.id}, 'confirmed', now())
      returning id
    `)) as unknown as { id: string }[];
    await tx.execute(sql`
      insert into tier2.notes (visit_id, practice_id, physician_id, patient_id, template_version_id, fields, icd10_codes, confirmed_by)
      values (${v1.id}, ${practice.id}, ${docA}, ${patientA}, ${ver.id}, '{"motiv":"control"}'::jsonb, '{}', ${docA})
    `);
    // Recall: only an old visit, 8 months back.
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${docA}, ${recallPatient}, ${ver.id}, 'confirmed', now() - interval '8 months')
    `);
    // Pending review.
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at, draft_ready_at)
      values (${practice.id}, ${docA}, ${patientA}, ${ver.id}, 'draft_ready', now(), now())
    `);
    // Follow-up.
    await tx.execute(sql`
      insert into tier2.followups (visit_id, patient_id, physician_id, practice_id, template_version_id, scheduled_at, status)
      values (${v1.id}, ${patientA}, ${docA}, ${practice.id}, ${ver.id}, now() + interval '3 days', 'scheduled')
    `);
  });

  // Issued invoice on A's appointment.
  await db1.execute(sql`
    insert into tier1.invoices (practice_id, appointment_id, patient_ref, seq, number, lines, total_cents, currency, status, issued_at)
    values (${practice.id}, ${appt.id}, ${patientA}, 1, '2026-000001',
            '[{"code":"CONS","description":"Consult","qty":1,"unit_cents":10000}]'::jsonb,
            10000, 'RON', 'issued', now())
  `);

  return { practiceId: practice.id, docA, docB, ctx, patientA };
}

describe("assistant read tools scoping (TASK-100)", () => {
  it("every tool returns only the calling physician's data", async () => {
    const s = await seed();
    const a = s.ctx(s.docA);
    const b = s.ctx(s.docB);

    const [schedA, schedB] = [await getSchedule(a, { days: 2 }), await getSchedule(b, { days: 2 })];
    expect(schedA.items).toHaveLength(1);
    expect(schedA.items[0].patientName).toBe("Ana Popescu AT");
    expect(schedB.items).toHaveLength(0);

    expect((await findOwnPatient(a, "Ana Popescu AT")).candidates).toHaveLength(1);
    expect((await findOwnPatient(b, "Ana Popescu AT")).candidates).toHaveLength(0);

    const summary = await getPatientSummary(a, { name: "Ana Popescu AT" });
    expect(summary.kind).toBe("summary");
    if (summary.kind === "summary") {
      expect(summary.context.source).toBe("authorizedPhysicianContext");
      expect(summary.context.patient.fullName).toBe("Ana Popescu AT");
    }
    expect((await getPatientSummary(b, { name: "Ana Popescu AT" })).kind).toBe("not_found");

    expect((await getFollowupsDue(a)).items).toHaveLength(1);
    expect((await getFollowupsDue(b)).items).toHaveLength(0);

    const recallA = await getRecallList(a, { months: 6 });
    expect(recallA.items.map((i) => i.patientName)).toEqual(["Ion Vechi AT"]);
    expect((await getRecallList(b, { months: 6 })).items).toHaveLength(0);

    const billA = await getBillingStatus(a);
    expect(billA.outstandingCount).toBe(1);
    expect(billA.outstandingCents).toBe(10000);
    expect((await getBillingStatus(b)).outstandingCount).toBe(0);

    expect((await getPendingReviews(a)).items).toHaveLength(1);
    expect((await getPendingReviews(b)).items).toHaveLength(0);

    const statsA = await getMyActivityStats(a);
    expect(statsA.confirmedThisMonth).toBeGreaterThanOrEqual(1);
    expect(statsA.pendingReviews).toBe(1);
    const statsB = await getMyActivityStats(b);
    expect(statsB.confirmedThisMonth).toBe(0);
    expect(statsB.pendingReviews).toBe(0);
  });

  it("organisation + per-patient tools: real data, no identity fields", async () => {
    const s = await seed();
    const a = s.ctx(s.docA);
    const b = s.ctx(s.docB);

    // Cabinet identity + address for getCabinetInfo; availability for slots.
    await db1.execute(sql`
      update tier1.practices
      set address_line = 'Str. Verde 3', city = 'Cluj', contact_phone = '+40371000111'
      where id = ${s.practiceId}
    `);
    await db1.execute(sql`
      insert into tier1.member_availability (practice_id, member_id, weekday, start_time, end_time)
      select ${s.practiceId}, ${s.docA}, d, '08:00', '16:00' from generate_series(0, 6) d
    `);

    const info = (await getCabinetInfo(a)) as {
      name: string; address: string; phone: string;
      team: { name: string; role: string }[];
    };
    expect(info.name).toBe("Cabinet AT");
    expect(info.address).toContain("Cluj");
    expect(info.team.map((t) => t.name).sort()).toEqual(["Dr. A", "Dr. B"]);

    const services = await getVisitTypesInfo(a);
    expect(services.items).toEqual([
      { name: "Consult", specialty: "cardiologie", durationMin: 30, price: "100 RON" },
    ]);

    // Free slots come from the real availability engine, own by default.
    const slots = await getFreeSlots(a, { days: 7 });
    expect("slots" in slots && slots.slots.length).toBeGreaterThan(0);
    if ("slots" in slots) {
      expect(slots.visitTypeName).toBe("Consult");
      expect(slots.slots.every((sl) => sl.physicianName === "Dr. A")).toBe(true);
    }
    // A named colleague resolves; an unknown one refuses.
    expect("error" in (await getFreeSlots(a, { physicianName: "Nimeni" }))).toBe(true);

    // Per-patient appointments: A sees Ana's upcoming; B has no such patient.
    const appts = await getPatientAppointments(a, { name: "Ana Popescu AT" });
    expect("upcoming" in appts && appts.upcoming).toHaveLength(1);
    expect((await getPatientAppointments(b, { name: "Ana Popescu AT" })).kind).toBe("not_found");

    // Labs: seeded under A, invisible to B (RLS), clinical fields only.
    await runWithPracticeContext(a, async (tx) => {
      await tx.execute(sql`
        insert into tier2.lab_results
          (practice_id, patient_id, physician_id, test_name, performed_by_lab,
           collected_at, value_text, unit, reference_range, status)
        values (${s.practiceId}, ${s.patientA}, ${s.docA}, 'Hemoglobină', 'Synevo',
                '2026-07-20', '13.2', 'g/dL', '12-16', 'confirmed')
      `);
    });
    const labs = await getPatientLabs(a, { name: "Ana Popescu AT" });
    expect("results" in labs && labs.results).toHaveLength(1);
    if ("results" in labs) {
      expect(labs.results[0]).toMatchObject({ testName: "Hemoglobină", value: "13.2" });
    }
    expect((await getPatientLabs(b, { name: "Ana Popescu AT" })).kind).toBe("not_found");

    // The identity-data rule at the tool boundary: the summary the model sees
    // carries no phone/birth-date keys, only age.
    const summary = await getPatientSummary(a, { name: "Ana Popescu AT" });
    if (summary.kind === "summary") {
      expect("phone" in summary.context.patient).toBe(false);
      expect("dateOfBirth" in summary.context.patient).toBe(false);
    }
  });

  it("a scripted agent turn runs the tool loop and returns text + cards", async () => {
    const s = await seed();
    let call = 0;
    const scripted: typeof runClaude = async () => {
      call++;
      if (call === 1) {
        return {
          content: [
            { type: "tool_use", id: "t1", name: "getMyActivityStats", input: {} },
          ],
        } as unknown as Awaited<ReturnType<typeof runClaude>>;
      }
      return {
        content: [
          { type: "text", text: "Aveți o notă în așteptare și o vizită confirmată luna aceasta." },
        ],
      } as unknown as Awaited<ReturnType<typeof runClaude>>;
    };

    const result = await runAssistantTurn(
      s.ctx(s.docA),
      {
        physicianName: "Dr. A",
        history: [{ role: "user", content: "Cum stau cu activitatea?" }],
      },
      { runClaudeFn: scripted },
    );
    expect(result.text).toContain("notă în așteptare");
    expect(result.cards).toHaveLength(1);
    expect(result.cards[0].tool).toBe("getMyActivityStats");
    expect((result.cards[0].data as { pendingReviews: number }).pendingReviews).toBe(1);
    expect(result.escalated).toBe(false);
  });
});
