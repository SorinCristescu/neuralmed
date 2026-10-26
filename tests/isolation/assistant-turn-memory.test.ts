import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members, practices } from "@/lib/db/tier1/schema";

// Ticket #99 (spec #67, 3.4): "Și ce analize are?" uses the patient of the
// previous turn. The first turn's tools come back in the history the client
// sends (nothing is saved), and the model sees them as the calls they were.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_tm_${suffix}`, name: "Cabinet TM", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Memorie" })
    .returning({ id: members.id });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });
  const ctx: PracticeContext = { practiceId: practice.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };
  const patientId = randomUUID();
  await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, 'Maria Memorie TM', ${practice.id})
    `);
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${doc.id}, ${patientId}, ${ver.id}, 'confirmed', now() - interval '5 days')
    `);
  });
  return { ctx, patientId };
}

type Reply = Awaited<ReturnType<typeof runClaude>>;
const reply = (content: unknown[]) => ({ content }) as unknown as Reply;

describe("the assistant remembers between turns (#99)", () => {
  it("«Și ce analize are?» uses the patient found in the previous turn", async () => {
    const s = await seed();

    // Turn 1: "Ce are Maria Memorie?" — the model looks her up by name.
    let call = 0;
    const turn1Model: typeof runClaude = async () => {
      call++;
      return call === 1
        ? reply([{ type: "tool_use", id: "a1", name: "getPatientSummary", input: { name: "Maria Memorie" } }])
        : reply([{ type: "text", text: "Maria Memorie, văzută acum 5 zile." }]);
    };
    const turn1 = await runAssistantTurn(
      s.ctx,
      { physicianName: "Dr. Memorie", history: [{ role: "user", content: "Ce are Maria Memorie?" }] },
      { runClaudeFn: turn1Model },
    );
    expect(turn1.trace).toEqual([expect.objectContaining({ tool: "getPatientSummary" })]);
    expect(turn1.trace[0].result).toContain(s.patientId);

    // Turn 2: the client sends turn 1 back with its trace. The model finds
    // the patient's id in the replayed tool result and asks for her labs.
    let seen = "";
    call = 0;
    const turn2Model: typeof runClaude = async (params) => {
      call++;
      if (call === 1) {
        seen = JSON.stringify((params as { messages: unknown[] }).messages);
        return reply([{ type: "tool_use", id: "b1", name: "getPatientLabs", input: { patientId: s.patientId } }]);
      }
      return reply([{ type: "text", text: "Nu are analize înregistrate." }]);
    };
    const turn2 = await runAssistantTurn(
      s.ctx,
      {
        physicianName: "Dr. Memorie",
        history: [
          { role: "user", content: "Ce are Maria Memorie?" },
          { role: "assistant", content: turn1.text, trace: turn1.trace },
          { role: "user", content: "Și ce analize are?" },
        ],
      },
      { runClaudeFn: turn2Model },
    );
    expect(seen).toContain('"type":"tool_use"');
    expect(seen).toContain('"name":"getPatientSummary"');
    expect(seen).toContain(s.patientId);
    expect(turn2.cards[0]).toMatchObject({ tool: "getPatientLabs", data: { kind: "ok", patientName: "Maria Memorie TM" } });
  });

  it("keeps no phone or birth date in what it remembers", async () => {
    const s = await seed();
    await runWithPracticeContext(s.ctx, async (tx) => {
      await tx.execute(sql`update tier2.patients set phone = '+40722999888', date_of_birth = '1970-02-03' where id = ${s.patientId}`);
    });
    let call = 0;
    const model: typeof runClaude = async () => {
      call++;
      return call === 1
        ? reply([{ type: "tool_use", id: "c1", name: "getPatientSummary", input: { name: "Maria Memorie" } }])
        : reply([{ type: "text", text: "Gata." }]);
    };
    const turn = await runAssistantTurn(
      s.ctx,
      { physicianName: "Dr. Memorie", history: [{ role: "user", content: "Ce are Maria Memorie?" }] },
      { runClaudeFn: model },
    );
    const remembered = JSON.stringify(turn.trace);
    expect(remembered).not.toContain("+40722999888");
    expect(remembered).not.toContain("1970-02-03");
  });
});
