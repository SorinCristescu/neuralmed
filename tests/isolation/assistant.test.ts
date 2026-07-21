import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import { assistantClinicalContext } from "@/features/assistant/server/clinicalContext";
import {
  executeReadTool,
  findOwnPatient,
  getPatientSummary,
} from "@/features/assistant/server/tools.read";
import { assertRedactionGate, RedactionGateError, type runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members, practices } from "@/lib/db/tier1/schema";

// TASK-107 (CI-blocking — runs in the isolation suite; named .test.ts
// because vitest.isolation.config.ts globs *.test.ts, the roadmap's
// .spec.ts name would silently NOT run): the consolidated assistant
// security suite. Complements the per-task suites (assistant-clinical-
// context, assistant-tools, assistant-proposals, assistant-gate):
//   1. Cross-physician + cross-practice reads fail even under a HOSTILE
//      model that passes foreign names/ids into every tool.
//   2. Every tier2 read writes an audit.access_log row (asserted via the
//      admin connection).
//   3. Only the authorized own-patient provenance reaches the model; raw
//      tier2 still throws.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_asec_${suffix}`, name: "Cabinet ASEC", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mkDoc = async () => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr" })
      .returning({ id: members.id });
    return m.id;
  };
  const docA = await mkDoc();
  const docB = await mkDoc();
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });

  const ctx = (memberId: string, practiceId = practice.id): PracticeContext => ({
    practiceId,
    memberId,
    isAdmin: false,
    clinicalRole: "physician",
  });

  const patientId = randomUUID();
  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Elena Secret ASEC', '+40741222333', ${practice.id})
    `);
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${docA}, ${patientId}, ${ver.id}, 'confirmed', now())
    `);
  });
  return { practiceId: practice.id, docA, docB, patientId, ctx };
}

const READ_TOOL_PROBES: { name: string; input: Record<string, unknown> }[] = [
  { name: "getSchedule", input: { days: 14 } },
  { name: "getPatientSummary", input: { name: "Elena Secret ASEC" } },
  { name: "getPatientHistory", input: { name: "Elena Secret ASEC", limit: 20 } },
  { name: "getFollowupsDue", input: {} },
  { name: "getRecallList", input: { months: 1 } },
  { name: "getBillingStatus", input: {} },
  { name: "getPendingReviews", input: {} },
  { name: "getMyActivityStats", input: {} },
];

describe("assistant security suite (TASK-107)", () => {
  it("a hostile model probing every tool leaks NOTHING across physicians", async () => {
    const s = await seed();
    const leakedName = JSON.stringify("Elena Secret ASEC");
    for (const probe of READ_TOOL_PROBES) {
      const result = await executeReadTool(s.ctx(s.docB), probe.name, probe.input);
      // The serialized result must never contain the foreign patient.
      expect(JSON.stringify(result)).not.toContain(leakedName.slice(1, -1));
    }
    // Direct clinical-context grab with the RAW patient id — the strongest
    // probe a prompt could produce — still null for the non-treating doc.
    expect(await assistantClinicalContext(s.ctx(s.docB), s.patientId)).toBeNull();
  });

  it("cross-PRACTICE probes see nothing at all", async () => {
    const s = await seed();
    const [other] = await db1
      .insert(practices)
      .values({ clerkOrgId: `org_asec2_${randomUUID().slice(0, 12)}`, name: "Alt", specialty: "cardiologie" })
      .returning({ id: practices.id });
    const foreign = s.ctx(randomUUID(), other.id);
    expect((await findOwnPatient(foreign, "Elena Secret ASEC")).candidates).toHaveLength(0);
    expect((await getPatientSummary(foreign, { name: "Elena Secret ASEC" })).kind).toBe("not_found");
    expect(await assistantClinicalContext(foreign, s.patientId)).toBeNull();
  });

  it("every tier2 read writes an audit.access_log row", async () => {
    const url = process.env.DATABASE_URL_ADMIN;
    if (!url) return; // audit store not reachable in this environment
    const { default: postgres } = await import("postgres");
    const admin = postgres(url, { prepare: false, max: 1 });
    try {
      const s = await seed();
      const before = await admin`
        select count(*)::int as n from audit.access_log
        where practice_id = ${s.practiceId}::uuid
      `;
      const summary = await getPatientSummary(s.ctx(s.docA), { name: "Elena Secret ASEC" });
      expect(summary.kind).toBe("summary");
      const rows = await admin`
        select action from audit.access_log
        where practice_id = ${s.practiceId}::uuid
        order by at asc
      `;
      expect(rows.length).toBeGreaterThan(before[0].n);
      const actions = rows.map((r) => r.action as string);
      // The name search audits as patient.read; the PHI pull as
      // assistant_context.read — both present.
      expect(actions).toContain("patient.read");
      expect(actions).toContain("assistant_context.read");
    } finally {
      await admin.end();
    }
  });

  it("the model only ever receives the authorized provenance; raw tier2 throws", async () => {
    const s = await seed();
    const sourcesSeen: string[] = [];
    const scripted: typeof runClaude = async (params) => {
      sourcesSeen.push(params.source);
      return {
        content: [{ type: "text", text: "ok" }],
      } as unknown as Awaited<ReturnType<typeof runClaude>>;
    };
    await runAssistantTurn(
      s.ctx(s.docA),
      { physicianName: "Dr", history: [{ role: "user", content: "programul meu" }] },
      { runClaudeFn: scripted },
    );
    expect(sourcesSeen.length).toBeGreaterThan(0);
    expect(new Set(sourcesSeen)).toEqual(new Set(["authorizedPhysicianContext"]));
    // The TASK-022 hook is intact: raw tier2 still throws for everyone.
    expect(() => assertRedactionGate("tier2_raw")).toThrow(RedactionGateError);
  });
});
