import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members, practices } from "@/lib/db/tier1/schema";

// Ticket #97 (spec #67, 3.2): on a patient's record, the assistant uses that
// patient when the doctor names none — but only after checking, on the
// server, that the patient is the doctor's. A colleague's record gives
// nothing, whatever the page says.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_sp_${suffix}`, name: "Cabinet SP", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mkDoc = async (name: string) => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: name })
      .returning({ id: members.id });
    return m.id;
  };
  const docA = await mkDoc("Dr. A");
  const docB = await mkDoc("Dr. B");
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
  const mine = randomUUID();
  const theirs = randomUUID();
  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${mine}, 'Ana Ecran SP', ${practice.id}), (${theirs}, 'Bogdan Coleg SP', ${practice.id})
    `);
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${docA}, ${mine}, ${ver.id}, 'confirmed', now() - interval '3 days'),
             (${practice.id}, ${docB}, ${theirs}, ${ver.id}, 'confirmed', now() - interval '3 days')
    `);
  });
  return { ctx, docA, mine, theirs };
}

/** A turn where the model asks for "this patient's" summary without naming anyone. */
async function askAboutThisPatient(ctx: PracticeContext, path: string) {
  const calls: { system: string; result?: string }[] = [];
  let call = 0;
  const scripted: typeof runClaude = async (params) => {
    call++;
    const p = params as { system: string | { text: string }[]; messages: { content: unknown }[] };
    // The prompt arrives as blocks since #101 (the cached part, then the volatile one).
    calls.push({ system: typeof p.system === "string" ? p.system : p.system.map((b) => b.text).join("\n") });
    if (call === 1) {
      return {
        content: [{ type: "tool_use", id: "t1", name: "getPatientSummary", input: {} }],
      } as unknown as Awaited<ReturnType<typeof runClaude>>;
    }
    calls[calls.length - 1].result = JSON.stringify(p.messages[p.messages.length - 1].content);
    return { content: [{ type: "text", text: "Gata." }] } as unknown as Awaited<ReturnType<typeof runClaude>>;
  };
  const turn = await runAssistantTurn(
    ctx,
    {
      physicianName: "Dr. A",
      history: [{ role: "user", content: "Ce are acest pacient?" }],
      page: { path, trail: ["Pacienți"] },
    },
    { runClaudeFn: scripted },
  );
  return { turn, calls };
}

describe("«acest pacient» from the screen (#97)", () => {
  it("uses the doctor's patient on the screen when the model names nobody", async () => {
    const s = await seed();
    const { turn, calls } = await askAboutThisPatient(s.ctx(s.docA), `/patients/${s.mine}?tab=istoric`);
    expect(calls[0].system).toContain("PACIENTUL DE PE ECRAN");
    expect(calls[0].system).toContain("Ana Ecran SP");
    const data = turn.cards[0].data as { kind: string };
    expect(data.kind).toBe("summary");
  });

  it("gives nothing for a colleague's patient, whatever the page says", async () => {
    const s = await seed();
    const { turn, calls } = await askAboutThisPatient(s.ctx(s.docA), `/patients/${s.theirs}`);
    expect(calls[0].system).not.toContain("PACIENTUL DE PE ECRAN");
    expect(calls[0].system).not.toContain("Bogdan Coleg SP");
    expect((turn.cards[0].data as { kind: string }).kind).toBe("not_found");
  });

  it("gives nothing off a patient's record", async () => {
    const s = await seed();
    const { calls } = await askAboutThisPatient(s.ctx(s.docA), "/appointments");
    expect(calls[0].system).not.toContain("PACIENTUL DE PE ECRAN");
  });
});
