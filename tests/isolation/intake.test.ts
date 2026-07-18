import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  createIntakeToken,
  loadIntakeForm,
  submitIntake,
} from "@/features/intake/server/actions";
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

// TASK-055 (CI-blocking, live DB): booking → single-use token → structured
// submission → a tier2.intake_responses row carrying the template_version_id.
// Also covers single-use, invalid-input + 5-attempt rate limit, and unknown
// tokens. The DB is shared, so every assertion scopes to this seed's rows.

const INTAKE_SCHEMA = {
  title: "Chestionar cardiologie",
  locale: "ro",
  fields: [
    { key: "fumator", label: "Sunteți fumător?", type: "checkbox", required: false },
    {
      key: "simptom",
      label: "Simptom principal",
      type: "select",
      required: true,
      options: [
        { value: "durere", label: "Durere în piept" },
        { value: "oboseala", label: "Oboseală" },
      ],
    },
  ],
};

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_intake_${suffix}`, name: "Cabinet Intake", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Intake",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "previsit_intake",
      name: "Intake cardiologie",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: INTAKE_SCHEMA, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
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
  const startsAt = new Date(Date.now() + 24 * 3600 * 1000);
  const [appt] = await db1
    .insert(appointments)
    .values({
      practiceId: practice.id,
      physicianId: doc.id,
      visitTypeId: vt.id,
      patientRef: randomUUID(),
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60000),
      status: "booked",
      channel: "staff",
    })
    .returning({ id: appointments.id });
  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: doc.id,
    isAdmin: false,
    clinicalRole: "physician",
  };
  return { appointmentId: appt.id, versionId: ver.id, ctx };
}

async function readResponses(ctx: PracticeContext, appointmentRef: string) {
  return runWithPracticeContext(ctx, async (tx) => {
    const rows = await tx.execute(sql`
      SELECT template_version_id, responses FROM tier2.intake_responses
      WHERE appointment_ref = ${appointmentRef}::uuid
    `);
    return rows as unknown as { template_version_id: string; responses: Record<string, unknown> }[];
  });
}

describe("pre-visit intake (TASK-055)", () => {
  it("booking → token → load → submit writes a tier2 response with template_version_id", async () => {
    const s = await seed();
    const token = await createIntakeToken(s.appointmentId);
    expect(token?.token).toBeTruthy();

    const load = await loadIntakeForm(token!.token);
    expect(load.ok).toBe(true);
    if (load.ok) expect(load.schema.fields.map((f) => f.key)).toContain("simptom");

    expect(await submitIntake(token!.token, { fumator: true, simptom: "durere" })).toEqual({
      ok: true,
    });

    const rows = await readResponses(s.ctx, s.appointmentId);
    expect(rows).toHaveLength(1);
    expect(rows[0].template_version_id).toBe(s.versionId);
    expect(rows[0].responses).toMatchObject({ simptom: "durere", fumator: true });
  });

  it("is single-use: a second submit is refused", async () => {
    const s = await seed();
    const token = (await createIntakeToken(s.appointmentId))!.token;
    expect(await submitIntake(token, { fumator: false, simptom: "durere" })).toEqual({
      ok: true,
    });
    expect(await submitIntake(token, { fumator: false, simptom: "oboseala" })).toEqual({
      ok: false,
      reason: "used",
    });
  });

  it("rejects invalid input and rate-limits after 5 attempts", async () => {
    const s = await seed();
    const token = (await createIntakeToken(s.appointmentId))!.token;
    for (let i = 0; i < 5; i++) {
      // missing the required 'simptom'
      expect(await submitIntake(token, { fumator: true })).toEqual({
        ok: false,
        reason: "validation",
      });
    }
    expect(await submitIntake(token, { simptom: "durere" })).toEqual({
      ok: false,
      reason: "rate_limited",
    });
  });

  it("unknown token → invalid on load and submit", async () => {
    expect(await loadIntakeForm("nope")).toEqual({ ok: false, reason: "invalid" });
    expect(await submitIntake("nope", {})).toEqual({ ok: false, reason: "invalid" });
  });
});
