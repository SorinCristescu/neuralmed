import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { generateAndStoreSummary } from "@/inngest/generate-visit-summary";
import { createIntakeToken, submitIntake } from "@/features/intake/server/tokens";
import { writeNoteFields } from "@/features/scribe/server/note-fields";
import { getDraftForContext } from "@/features/scribe/server/capture";
import { reviewFieldForContext } from "@/features/scribe/server/review";
import { confirmNoteForContext } from "@/features/scribe/server/confirm";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithPracticeContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  cabinetTelephony,
  formTemplateVersions,
  formTemplates,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// TASK-087 — full-system regression of the POST-BOOKING patient journey
// (PRD Flow: booking → intake → visit → summary), stitched through the REAL
// cores on the live DB with mocked vendors. The follow-up and sending the
// summary to the patient stopped with WhatsApp (ADR-0002) and come back with
// the patient portal. Complements, not duplicates:
//   · magic-moment review depth    → tests/isolation/magic-moment.test.ts
//   · role-based report access     → tests/isolation/reports.test.ts
//   · patient portal reads         → tests/isolation/patient-portal.test.ts
//   · invoice generation           → tests/isolation/billing-invoices.test.ts
// (SIUI validation waits on TASK-068 — the export format is BLOCKED.)

const PATIENT_PHONE = "+40722000333";

const NOTE_SCHEMA = {
  title: "Notă consult",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motivul prezentării", type: "text", required: true },
  ],
};

const INTAKE_SCHEMA = {
  title: "Chestionar pre-vizită",
  locale: "ro",
  fields: [
    { key: "simptome", label: "Ce simptome aveți?", type: "textarea", required: true },
  ],
};

const DRAFT = {
  motiv: {
    value: "durere lombară de o săptămână",
    confidence: 0.9,
    evidence: "durere lombară",
    status: "pending",
  },
};

// The summary the mocked model returns: grounded (no numbers the note
// doesn't carry), plain RO.
const SUMMARY_TEXT =
  "Ați fost consultat pentru durere lombară. Urmați recomandările medicului " +
  "și reveniți dacă simptomele persistă.";

function claudeText(text: string) {
  return {
    content: [{ type: "text", text }],
    usage: { input_tokens: 10, output_tokens: 10 },
  } as unknown as Awaited<ReturnType<typeof runClaude>>;
}

describe("🧭 patient journey — intake → visit → summary → follow-up escalation", () => {
  const physicianClerkId = `user_${randomUUID().slice(0, 12)}`;
  let practiceId = "";
  let physicianId = "";
  let patientId = "";
  let appointmentId = "";
  let visitId = "";

  const ctx = (): PracticeContext => ({
    practiceId,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  });

  it("seeds the practice: physician, templates, visit type, booked appointment", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_journey_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Journey",
        specialty: "general",
        subscriptionTier: "professional",
      })
      .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });
    practiceId = practice.id;

    const [dr] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: physicianClerkId,
        role: "physician",
        displayName: "Dr. Journey",
        specialty: "general",
      })
      .returning({ id: members.id });
    physicianId = dr.id;

    async function template(kind: string, name: string, schema: unknown) {
      const [t] = await db1
        .insert(formTemplates)
        .values({ practiceId, kind, name, status: "active", currentVersion: 1 })
        .returning({ id: formTemplates.id });
      await db1.insert(formTemplateVersions).values({
        templateId: t.id,
        version: 1,
        schema,
        publishedAt: new Date(),
      });
      return t.id;
    }
    const noteTemplateId = await template("clinical_note", "Notă", NOTE_SCHEMA);
    const intakeTemplateId = await template(
      "previsit_intake",
      "Chestionar",
      INTAKE_SCHEMA,
    );

    const [vt] = await db1
      .insert(visitTypes)
      .values({
        practiceId,
        name: "Consultație",
        specialty: "general",
        noteTemplateId,
        intakeTemplateId,
      })
      .returning({ id: visitTypes.id });

    patientId = randomUUID();
    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, phone, created_by_practice_id)
        values (${patientId}, 'Maria Ionescu', ${PATIENT_PHONE}, ${practiceId})
      `),
    );

    const startsAt = new Date(Date.now() + 3 * 3600_000);
    const [appt] = await db1
      .insert(appointments)
      .values({
        practiceId,
        physicianId,
        visitTypeId: vt.id,
        patientRef: patientId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60_000),
        status: "booked",
        channel: "phone_ai",
      })
      .returning({ id: appointments.id });
    appointmentId = appt.id;
    expect(appointmentId).toBeTruthy();
  });

  it("INTAKE: tokenized link → submit → single-use enforced", async () => {
    const token = await createIntakeToken(appointmentId);
    expect(token).toBeTruthy();

    const submitted = await submitIntake(token!.token, {
      simptome: "Durere lombară de o săptămână, fără iradiere.",
    });
    expect(submitted.ok).toBe(true);

    // Single-use: a second submit on the same token is refused.
    const replay = await submitIntake(token!.token, { simptome: "x" });
    expect(replay.ok).toBe(false);
  });

  it("VISIT: draft_ready visit linked to the appointment surfaces the intake, review → immutable note", async () => {
    // Pipeline output seeded (extraction is live-model, cred-gated) — the
    // journey picks up where the pipeline hands off, like magic-moment.
    // Resolve the NOTE template's version (the seed created three kinds).
    const noteVersion = (await db1.execute(sql`
      select v.id from tier1.form_template_versions v
      join tier1.form_templates t on t.id = v.template_id
      where t.practice_id = ${practiceId} and t.kind = 'clinical_note'
      limit 1
    `)) as unknown as { id: string }[];

    visitId = await runWithPracticeContext(ctx(), async (tx) => {
      const rows = (await tx.execute(sql`
        insert into tier2.visits
          (practice_id, physician_id, patient_id, appointment_id,
           note_template_version_id, status, started_at, ended_at)
        values (${practiceId}, ${physicianId}, ${patientId}, ${appointmentId},
                ${noteVersion[0].id}, 'draft_ready', now() - interval '20 minutes', now())
        returning id
      `)) as unknown as { id: string }[];
      await tx.execute(sql`
        insert into tier2.note_drafts (visit_id, practice_id, physician_id)
        values (${rows[0].id}, ${practiceId}, ${physicianId})
      `);
      // W4-c: field VALUES live in tier2.visit_note_field. Seeding through the
      // repository is what the pipeline does, so the fixture exercises the
      // real write path rather than a storage shape nothing reads any more.
      await writeNoteFields(tx, {
        visitId: rows[0].id,
        practiceId,
        physicianId,
        schema: NOTE_SCHEMA as never,
        fields: DRAFT as never,
      });
      return rows[0].id;
    });

    // The intake the patient submitted is visible on the visit surface.
    const draft = await getDraftForContext(ctx(), { visitId });
    expect(draft.ok).toBe(true);
    if (draft.ok) {
      expect(draft.data.intakes[0]?.values.simptome).toContain("Durere lombară");
    }

    const reviewed = await reviewFieldForContext(ctx(), {
      visitId,
      fieldKey: "motiv",
      action: { kind: "confirm" },
    });
    expect(reviewed.ok).toBe(true);

    const confirmed = await confirmNoteForContext(ctx(), { visitId });
    expect(confirmed.ok).toBe(true);
  });

  it("SUMMARY: grounded plain-language summary stored for the portal, sent nowhere", async () => {
    const result = await generateAndStoreSummary(
      { visitId, practiceId, physicianId },
      { runClaudeFn: async () => claudeText(SUMMARY_TEXT) },
    );
    expect(result).toEqual({ ok: true });
    await runWithPracticeContext(ctx(), async (tx) => {
      const [row] = (await tx.execute(sql`
        select summary, sent_at from tier2.visit_summaries where visit_id = ${visitId}
      `)) as unknown as { summary: string; sent_at: string | null }[];
      expect(row.summary).toContain("durere lombară");
      expect(row.sent_at).toBeNull();
    });

    // Idempotent: a replay never re-generates.
    const replay = await generateAndStoreSummary(
      { visitId, practiceId, physicianId },
      {
        runClaudeFn: async () => {
          throw new Error("must not re-generate");
        },
      },
    );
    expect(replay).toEqual({ ok: true });
  });
});
