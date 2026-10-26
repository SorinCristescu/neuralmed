import { randomUUID } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import type { RunClaudeParams, runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members, practices } from "@/lib/db/tier1/schema";

// Ticket #101 (spec #67, 3.6): the assistant's fixed prompt is the cached
// prefix and the time comes after it; the conversation carries a breakpoint;
// the tools of one step run together and come back in one message, in order;
// the model follows the kind of question.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_sp_${suffix}`, name: "Cabinet Viteză", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Rapid" })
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
    await tx.execute(sql`insert into tier2.patients (id, full_name, created_by_practice_id) values (${patientId}, 'Rapid Pacient SP', ${practice.id})`);
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${doc.id}, ${patientId}, ${ver.id}, 'confirmed', now() - interval '2 days')
    `);
  });
  return { ctx, patientId };
}

type Reply = Awaited<ReturnType<typeof runClaude>>;
const reply = (content: unknown[]) => ({ content }) as unknown as Reply;

describe("assistant speed (#101)", () => {
  it("caches the fixed prompt and the conversation, runs a step's tools together, in order", async () => {
    const s = await seed();
    const calls: RunClaudeParams[] = [];
    const model: typeof runClaude = async (params) => {
      calls.push(structuredClone(params));
      return calls.length === 1
        ? reply([
            { type: "tool_use", id: "a", name: "getSchedule", input: {} },
            { type: "tool_use", id: "b", name: "getCabinetInfo", input: {} },
          ])
        : reply([{ type: "text", text: "Gata." }]);
    };
    await runAssistantTurn(s.ctx, { physicianName: "Dr. Rapid", history: [{ role: "user", content: "Program și cabinet?" }] }, { runClaudeFn: model });

    // The system prompt: the fixed part cached, the time after it.
    const system = calls[0].system as Anthropic.TextBlockParam[];
    expect(system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(system[0].text).not.toContain("Acum este");
    expect(system[1].text).toContain("Acum este");
    expect(system[1].cache_control).toBeUndefined();
    expect(calls[0].task).toBe("assistant");

    // Step 2: both results in ONE user message, in the order asked, and that
    // message carries the conversation's breakpoint.
    const last = calls[1].messages[calls[1].messages.length - 1];
    const blocks = last.content as Anthropic.ToolResultBlockParam[];
    expect(blocks.map((b) => b.tool_use_id)).toEqual(["a", "b"]);
    expect((blocks[1] as { cache_control?: unknown }).cache_control).toEqual({ type: "ephemeral" });
  });

  it("writes a clinical summary on the stronger model", async () => {
    const s = await seed();
    const tasks: string[] = [];
    const model: typeof runClaude = async (params) => {
      tasks.push(params.task);
      return tasks.length === 1
        ? reply([{ type: "tool_use", id: "s", name: "getPatientSummary", input: { patientId: s.patientId } }])
        : reply([{ type: "text", text: "Rezumat." }]);
    };
    const turn = await runAssistantTurn(s.ctx, { physicianName: "Dr. Rapid", history: [{ role: "user", content: "Rezumatul lui Rapid?" }] }, { runClaudeFn: model });
    expect(tasks).toEqual(["assistant", "assistant_escalated"]);
    expect(turn.escalated).toBe(true);
  });

  it("logs the assistant's tasks and the cache counts in ai_usage (0135)", async () => {
    const s = await seed();
    await db1.execute(sql`
      insert into tier1.ai_usage (practice_id, task, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
      values (${s.ctx.practiceId}, 'assistant', 'm', 1, 1, 3000, 500),
             (${s.ctx.practiceId}, 'assistant_escalated', 'm', 1, 1, 0, 0),
             (${s.ctx.practiceId}, 'lab_extract', 'm', 1, 1, 0, 0)
    `);
    const [row] = (await db1.execute(sql`
      select count(*)::int as n, sum(cache_read_tokens)::int as reads from tier1.ai_usage where practice_id = ${s.ctx.practiceId}
    `)) as unknown as { n: number; reads: number }[];
    expect(row).toEqual({ n: 3, reads: 3000 });
  });
});
