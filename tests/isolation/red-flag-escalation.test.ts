import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createIntakeToken, submitIntake } from "@/features/intake/server/tokens";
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

// W7 (audit W0-1 → I-8), end to end against the live DB.
//
// ⚠️ THIS IS THE FILE THAT MAKES `red_flag` HONEST. The safety type shipped for
// months telling the authoring physician "orice valoare pozitivă escaladează
// către medic" while NO escalation code existed anywhere — the widest kind of
// defect, because a starter template carries the promise to every practice
// that adopts it. W0 removed the promise; W7 built the routing. The unit suite
// pins the detection RULE; this pins that a real submission through the real
// token path produces a real task, visible to the right physician and to
// nobody else.
//
// The routing itself was derived, not invented (audit I-8 never defined it):
// followup_urgent already routes a patient's alarming form answer to the
// treating physician, and this reuses that path exactly.

const SCHEMA = {
  title: "Chestionar pre-consult",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motivul vizitei", type: "textarea", required: false },
    {
      key: "durere_toracica",
      label: "Durere în piept",
      type: "checkbox",
      required: false,
      safetyType: "red_flag",
    },
    {
      key: "simptome_grave",
      label: "Simptome de alarmă",
      type: "multiselect",
      required: false,
      safetyType: "red_flag",
      options: [
        { value: "niciunul", label: "Niciunul" },
        { value: "lesin", label: "Leșin" },
      ],
    },
  ],
};

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_rf_${suffix}`,
      name: "Cabinet Red Flag",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const mkDoc = async (name: string) => {
    const [m] = await db1
      .insert(members)
      .values({
        practiceId: practice.id,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: name,
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    return m.id;
  };
  const treating = await mkDoc("Dr. Curant");
  const colleague = await mkDoc("Dr. Coleg");

  const [tmpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "previsit_intake",
      name: "Intake cu semnale",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  await db1
    .insert(formTemplateVersions)
    .values({
      templateId: tmpl.id,
      version: 1,
      schema: SCHEMA,
      publishedAt: new Date(),
    });
  const [vt] = await db1
    .insert(visitTypes)
    .values({
      practiceId: practice.id,
      name: "Control",
      specialty: "cardiologie",
      durationMin: 30,
      intakeTemplateId: tmpl.id,
    })
    .returning({ id: visitTypes.id });

  // A REAL tier2.patients row, not a bare UUID. tier1.appointments.patient_ref
  // is an opaque pointer with no cross-schema FK, so a random UUID is enough
  // to book — but tier2.tasks.patient_id has a real FK AND the 0017 anti-claim
  // guard (patient_visible), so the escalation cannot attach to a patient that
  // does not exist. In production resolvePatient creates this row at booking;
  // only the fixture was unrealistic.
  const patientId = randomUUID();
  const ctxTreating: PracticeContext = {
    practiceId: practice.id,
    memberId: treating,
    isAdmin: false,
    clinicalRole: "physician",
  };
  await runWithPracticeContext(ctxTreating, (tx) =>
    tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, 'Pacient Red Flag', ${practice.id})
    `),
  );

  const startsAt = new Date(Date.now() + 24 * 3600 * 1000);
  const [appt] = await db1
    .insert(appointments)
    .values({
      practiceId: practice.id,
      physicianId: treating,
      visitTypeId: vt.id,
      patientRef: patientId,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60000),
      status: "booked",
      channel: "staff",
    })
    .returning({ id: appointments.id });

  const ctx = (memberId: string): PracticeContext => ({
    practiceId: practice.id,
    memberId,
    isAdmin: false,
    clinicalRole: "physician",
  });
  return {
    practiceId: practice.id,
    appointmentId: appt.id,
    patientId,
    treating,
    colleague,
    ctx,
  };
}

async function openRedFlagTasks(ctx: PracticeContext, patientId: string) {
  return runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select id, source, physician_id, detail, status
      from tier2.tasks
      where patient_id = ${patientId}::uuid and source = 'red_flag_response'
    `)) as unknown as {
      id: string;
      source: string;
      physician_id: string | null;
      detail: { hits?: { field: string; label: string; answer: string }[]; contextKind?: string };
      status: string;
    }[],
  );
}

describe("W7 — red_flag escalation, end to end", () => {
  it("a marked answer creates ONE task for the treating physician", async () => {
    const s = await seed();
    const token = await createIntakeToken(s.appointmentId);
    expect(token?.token).toBeTruthy();

    const result = await submitIntake(token!.token, {
      motiv: "control",
      durere_toracica: true,
      simptome_grave: ["lesin"],
    });
    expect(result.ok).toBe(true);

    const tasks = await openRedFlagTasks(s.ctx(s.treating), s.patientId);
    // ONE task, not one per flagged field: three flagged answers on the same
    // form are one clinical situation, and three notifications for it would
    // train the physician to dismiss them.
    expect(tasks).toHaveLength(1);
    expect(tasks[0].physician_id).toBe(s.treating);
    expect(tasks[0].status).toBe("open");
    expect(tasks[0].detail.contextKind).toBe("intake");

    const hits = tasks[0].detail.hits ?? [];
    expect(hits.map((h) => h.field).sort()).toEqual([
      "durere_toracica",
      "simptome_grave",
    ]);
    // The answer is readable without loading the schema — a physician should
    // not have to decode `lesin`.
    expect(hits.find((h) => h.field === "simptome_grave")?.answer).toBe("Leșin");
  });

  it("a colleague never sees it — the escalation is clinically scoped", async () => {
    // The 0017 role policy: "physician tasks → physicians only, and when
    // physician_id is set, ONLY that physician". A red flag is a patient's
    // private disclosure to their own doctor, not practice-wide news.
    const s = await seed();
    const token = await createIntakeToken(s.appointmentId);
    const result = await submitIntake(token!.token, {
      motiv: "",
      durere_toracica: true,
      simptome_grave: [],
    });
    expect(result.ok).toBe(true);

    expect(await openRedFlagTasks(s.ctx(s.treating), s.patientId)).toHaveLength(1);
    expect(await openRedFlagTasks(s.ctx(s.colleague), s.patientId)).toHaveLength(0);
  });

  it("another practice sees nothing", async () => {
    const s = await seed();
    const other = await seed();
    const token = await createIntakeToken(s.appointmentId);
    await submitIntake(token!.token, {
      motiv: "",
      durere_toracica: true,
      simptome_grave: [],
    });

    const crossTenant = await openRedFlagTasks(
      { ...s.ctx(s.treating), practiceId: other.practiceId },
      s.patientId,
    );
    expect(crossTenant).toHaveLength(0);
  });

  it("an unmarked submission creates NO task", async () => {
    // The other half of the bargain. An escalation that fires on every
    // submission is noise, and noise is how a real one gets dismissed.
    const s = await seed();
    const token = await createIntakeToken(s.appointmentId);
    const result = await submitIntake(token!.token, {
      motiv: "control de rutină",
      durere_toracica: false,
      simptome_grave: ["niciunul"],
    });
    expect(result.ok).toBe(true);

    expect(await openRedFlagTasks(s.ctx(s.treating), s.patientId)).toHaveLength(0);
  });

  it("the submission still succeeds, and the response is still written", async () => {
    // The escalation runs AFTER the token is consumed and outside the response
    // write, so a failure in it can never tell a patient to fill the form
    // again. This asserts the ordering held: both the response row and the
    // task exist for the same submission.
    const s = await seed();
    const token = await createIntakeToken(s.appointmentId);
    const result = await submitIntake(token!.token, {
      motiv: "",
      durere_toracica: true,
      simptome_grave: [],
    });
    expect(result.ok).toBe(true);

    const responses = await runWithPracticeContext(s.ctx(s.treating), async (tx) =>
      (await tx.execute(sql`
        select responses from tier2.intake_responses
        where appointment_ref = ${s.appointmentId}::uuid
      `)) as unknown as { responses: Record<string, unknown> }[],
    );
    expect(responses).toHaveLength(1);
    expect(responses[0].responses.durere_toracica).toBe(true);
    expect(await openRedFlagTasks(s.ctx(s.treating), s.patientId)).toHaveLength(1);
  });
});
