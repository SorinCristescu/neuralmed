import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { generateAndDeliverSummary } from "@/inngest/generate-visit-summary";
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

// TASK-058 (CI-blocking, live DB): note.confirmed → plain-language summary
// stored in tier2.visit_summaries (the portal record) + WhatsApp delivery.
// The model is faked; the groundedness backstop is exercised for real.

const fakeClaude =
  (text: string): typeof runClaude =>
  async () =>
    ({ content: [{ type: "text", text }] }) as unknown as Awaited<
      ReturnType<typeof runClaude>
    >;

function collector() {
  const sent: { to: string; body: string }[] = [];
  const transport: OutboundTransport = async (input) => {
    sent.push({ to: input.to, body: input.body });
    return { sid: `SMsum${sent.length}` };
  };
  return { sent, transport };
}

const NOTE_SCHEMA = {
  title: "Notă cardiologie",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motivul vizitei", type: "text", required: true },
    {
      key: "tensiune",
      label: "Tensiune sistolică",
      type: "number",
      required: false,
      unit: "mmHg",
    },
  ],
};

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const physicianId = randomUUID();
  const patientId = randomUUID();
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_sum_${suffix}`,
      name: "Cabinet Summary",
      specialty: "cardiologie",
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
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId: practice.id,
      kind: "clinical_note",
      name: "Notă summary test",
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({
      templateId: tmpl.id,
      version: 1,
      schema: NOTE_SCHEMA,
      publishedAt: new Date(),
    })
    .returning({ id: formTemplateVersions.id });

  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };
  const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

  const visitId = await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Pacient Summary', ${phone}, ${practice.id})
    `);
    const vrows = (await tx.execute(sql`
      insert into tier2.visits
        (practice_id, physician_id, patient_id, note_template_version_id,
         status, started_at)
      values (${practice.id}, ${physicianId}, ${patientId}, ${ver.id},
              'confirmed', now())
      returning id
    `)) as unknown as { id: string }[];
    await tx.execute(sql`
      insert into tier2.notes
        (visit_id, practice_id, physician_id, patient_id,
         template_version_id, fields, icd10_codes, confirmed_by)
      values (${vrows[0].id}, ${practice.id}, ${physicianId}, ${patientId},
              ${ver.id},
              ${JSON.stringify({ motiv: "durere toracică", tensiune: "145" })}::jsonb,
              '{}', ${physicianId})
    `);
    return vrows[0].id;
  });

  return { practiceId: practice.id, physicianId, ctx, visitId, phone };
}

const readSummary = (ctx: PracticeContext, visitId: string) =>
  runWithPracticeContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select summary, sent_at from tier2.visit_summaries
      where visit_id = ${visitId}
    `)) as unknown as { summary: string; sent_at: string | null }[],
  );

describe("generate-visit-summary (TASK-058)", () => {
  it("stores the portal record, delivers on WhatsApp, and is idempotent", async () => {
    const s = await seed();
    const { sent, transport } = collector();
    const grounded =
      "Ați fost consultat pentru durere toracică. Tensiunea măsurată a fost 145 mmHg.";

    const result = await generateAndDeliverSummary(
      { visitId: s.visitId, practiceId: s.practiceId, physicianId: s.physicianId },
      { runClaudeFn: fakeClaude(grounded), transport },
    );
    expect(result).toEqual({ ok: true, delivered: true });

    const rows = await readSummary(s.ctx, s.visitId);
    expect(rows).toHaveLength(1);
    expect(rows[0].summary).toBe(grounded);
    expect(rows[0].sent_at).not.toBeNull();

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(s.phone);
    expect(sent[0].body).toContain(grounded);
    expect(sent[0].body).toContain("nu conține recomandări noi");

    // Retry after full success: no regeneration, no re-send.
    const again = await generateAndDeliverSummary(
      { visitId: s.visitId, practiceId: s.practiceId, physicianId: s.physicianId },
      { runClaudeFn: fakeClaude("ALT TEXT"), transport },
    );
    expect(again).toEqual({ ok: true, delivered: true });
    expect(sent).toHaveLength(1);
    expect((await readSummary(s.ctx, s.visitId))[0].summary).toBe(grounded);
  });

  it("refuses an ungrounded summary — nothing stored, nothing sent (FR-024)", async () => {
    const s = await seed();
    const { sent, transport } = collector();
    // 999 appears nowhere in the note → grounding fails on both attempts.
    const result = await generateAndDeliverSummary(
      { visitId: s.visitId, practiceId: s.practiceId, physicianId: s.physicianId },
      {
        runClaudeFn: fakeClaude("Luați 999mg de paracetamol."),
        transport,
      },
    );
    expect(result).toEqual({ ok: false, reason: "ungrounded" });
    expect(await readSummary(s.ctx, s.visitId)).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("unknown visit → no_note", async () => {
    const s = await seed();
    const { transport } = collector();
    const result = await generateAndDeliverSummary(
      { visitId: randomUUID(), practiceId: s.practiceId, physicianId: s.physicianId },
      { runClaudeFn: fakeClaude("x"), transport },
    );
    expect(result).toEqual({ ok: false, reason: "no_note" });
  });
});
