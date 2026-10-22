import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { classifyFollowupResponse } from "@/inngest/classify-followup-response";
import { generateAndDeliverSummary } from "@/inngest/generate-visit-summary";
import { sendDueFollowups } from "@/inngest/send-followups";
import { bindFollowupResponse } from "@/features/reception/server/conversation";
import type { OutboundTransport } from "@/features/reception/server/messages";
import { createIntakeToken, submitIntake } from "@/features/intake/server/tokens";
import { writeNoteFields } from "@/features/scribe/server/note-fields";
import { scheduleFollowupForContext } from "@/features/followup/server/followups";
import { getDraftForContext } from "@/features/scribe/server/capture";
import { reviewFieldForContext } from "@/features/scribe/server/review";
import { confirmNoteForContext } from "@/features/scribe/server/confirm";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithAuditedSystemContext,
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
// (PRD Flow: booking → intake → visit → summary → follow-up escalation),
// stitched through the REAL cores on the live DB with mocked vendors.
// Complements, not duplicates:
//   · WhatsApp booking happy path  → tests/e2e/whatsapp-booking.spec.ts
//   · magic-moment review depth    → tests/isolation/magic-moment.test.ts
//   · role-based report access     → tests/isolation/reports.test.ts
//   · patient portal reads         → tests/isolation/patient-portal.test.ts
//   · invoice generation           → tests/isolation/billing-invoices.test.ts
// (SIUI validation waits on TASK-068 — the export format is BLOCKED.)

const PATIENT_PHONE = "+40722000333";
const PRACTICE_WA = "+40311000333";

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

const FOLLOWUP_SCHEMA = {
  title: "Follow-up",
  locale: "ro",
  fields: [
    { key: "stare", label: "Cum vă simțiți după consultație?", type: "text" },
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
  let followupTemplateId = "";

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
    // Patient messages leave from the WhatsApp sender, never the voice number.
    whatsappSenderId: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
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
    followupTemplateId = await template("followup", "Follow-up", FOLLOWUP_SCHEMA);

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
        channel: "whatsapp",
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

  it("SUMMARY: grounded plain-language summary generated and delivered on WhatsApp", async () => {
    const sends: { to: string; body: string }[] = [];
    const transport: OutboundTransport = async (input) => {
      sends.push({ to: input.to, body: input.body });
      return { sid: `SM${randomUUID().replaceAll("-", "").slice(0, 32)}` };
    };

    const result = await generateAndDeliverSummary(
      { visitId, practiceId, physicianId },
      { runClaudeFn: async () => claudeText(SUMMARY_TEXT), transport },
    );
    expect(result).toEqual({ ok: true, delivered: true });
    expect(sends).toHaveLength(1);
    expect(sends[0].to).toBe(PATIENT_PHONE);
    expect(sends[0].body).toContain("durere lombară");

    // Idempotent: a replay never re-sends.
    const replay = await generateAndDeliverSummary(
      { visitId, practiceId, physicianId },
      {
        runClaudeFn: async () => {
          throw new Error("must not re-generate");
        },
        transport: async () => {
          throw new Error("must not re-send");
        },
      },
    );
    expect(replay).toEqual({ ok: true, delivered: true });
  });

  it("FOLLOW-UP: scheduled → cron sends → patient answers badly → escalated physician task", async () => {
    const scheduled = await scheduleFollowupForContext(ctx(), {
      visitId,
      templateId: followupTemplateId,
      days: 3,
    });
    expect(scheduled.ok).toBe(true);

    // Time-travel: make it due now. Followups UPDATE is system-context-only
    // (0033 RLS — physicians never edit a scheduled follow-up).
    await runWithAuditedSystemContext(
      practiceId,
      { action: "followup.write", resourceTable: "tier2.followups" },
      (tx) =>
        tx.execute(sql`
          update tier2.followups set scheduled_at = now() - interval '1 hour'
          where visit_id = ${visitId}
        `),
    );

    const sends: string[] = [];
    const sent = await sendDueFollowups({
      practiceIds: [practiceId],
      transport: async (input) => {
        sends.push(input.body);
        return { sid: `SM${randomUUID().replaceAll("-", "").slice(0, 32)}` };
      },
    });
    expect(sent.sent).toBe(1);
    expect(sends[0]).toContain("Cum vă simțiți după consultație?");

    // The patient replies with the structured "need help" quick reply ("2")
    // — deterministic mapping, the model is never consulted.
    const bound = await bindFollowupResponse({
      practiceId,
      patientPhone: PATIENT_PHONE,
      body: "2",
    });
    expect(bound.matched).toBe(true);
    if (!bound.matched) return;

    const classified = await classifyFollowupResponse(
      { followupId: bound.followupId, practiceId },
      {
        runClaudeFn: async () => {
          throw new Error("structured replies never reach the model");
        },
        transport: async () => ({ skipped: true }),
      },
    );
    expect(classified.ok).toBe(true);

    // The escalation is durable: followup escalated + a physician task.
    await runWithPracticeContext(ctx(), async (tx) => {
      const [f] = (await tx.execute(sql`
        select status, classification from tier2.followups where visit_id = ${visitId}
      `)) as unknown as { status: string; classification: string }[];
      expect(f.status).toBe("escalated");
      expect(["needs_attention", "urgent"]).toContain(f.classification);

      const tasks = (await tx.execute(sql`
        select id from tier2.tasks
        where practice_id = ${practiceId}
          and physician_id = ${physicianId}
          and source in ('followup_attention', 'followup_urgent')
          and detail->>'followupId' is not null
      `)) as unknown as { id: string }[];
      expect(tasks.length).toBeGreaterThanOrEqual(1);
    });
  });
});
