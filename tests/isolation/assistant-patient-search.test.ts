import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import { findOwnPatient, getPatientSummary } from "@/features/assistant/server/tools.read";
import { proposeBooking } from "@/features/assistant/server/tools.write";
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

// Ticket #96 (spec #67, 3.1): the assistant finds the doctor's patient by
// name in any order, without diacritics and with a small slip, among the
// patients seen by or booked with the doctor. Candidates carry an id, every
// read tool and proposal takes `patientId`, so two namesakes never get mixed
// up. Phone and birth date never reach the model.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_ps_${suffix}`, name: "Cabinet PS", specialty: "cardiologie" })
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

  const ids = {
    maria: randomUUID(), // seen by A
    stefan: randomUUID(), // booked with A, not seen yet
    popaOld: randomUUID(), // seen by A long ago
    popaNew: randomUUID(), // seen by A last week — a namesake
    elena: randomUUID(), // seen by B only
  };
  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, date_of_birth, created_by_practice_id)
      values (${ids.maria}, 'Maria Popescu PS', '+40722000001', '1980-03-04', ${practice.id}),
             (${ids.stefan}, 'Ștefan Ionescu PS', '+40722000002', '1975-05-06', ${practice.id}),
             (${ids.popaOld}, 'Ion Popa PS', '+40722000003', '1950-01-01', ${practice.id}),
             (${ids.popaNew}, 'Ion Popa PS', '+40722000004', '1990-12-12', ${practice.id}),
             (${ids.elena}, 'Elena Marin PS', '+40722000005', '1985-07-08', ${practice.id})
    `);
    const visit = async (patientId: string, physicianId: string, daysAgo: number) =>
      tx.execute(sql`
        insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
        values (${practice.id}, ${physicianId}, ${patientId}, ${ver.id}, 'confirmed',
                now() - ${`${daysAgo} days`}::interval)
      `);
    await visit(ids.maria, docA, 20);
    await visit(ids.popaOld, docA, 200);
    await visit(ids.popaNew, docA, 7);
    await visit(ids.elena, docB, 10);
  });
  const tomorrow = new Date(Date.now() + 86_400_000);
  await db1.insert(appointments).values({
    practiceId: practice.id,
    physicianId: docA,
    visitTypeId: vt.id,
    patientRef: ids.stefan,
    startsAt: tomorrow,
    endsAt: new Date(tomorrow.getTime() + 1_800_000),
    status: "booked",
    channel: "staff",
  });
  return { ctx, docA, docB, ids };
}

const names = (r: { candidates: { fullName: string }[] }) => r.candidates.map((c) => c.fullName);

describe("assistant patient search (#96)", () => {
  it("finds the patient with the names in any order", async () => {
    const s = await seed();
    expect(names(await findOwnPatient(s.ctx(s.docA), "Popescu Maria"))).toEqual(["Maria Popescu PS"]);
  });

  it("finds the patient without diacritics, and one booked but not yet seen", async () => {
    const s = await seed();
    expect(names(await findOwnPatient(s.ctx(s.docA), "Stefan Ionescu"))).toEqual(["Ștefan Ionescu PS"]);
  });

  it("tolerates a small slip in the name", async () => {
    const s = await seed();
    expect(names(await findOwnPatient(s.ctx(s.docA), "Popesu Maria"))).toEqual(["Maria Popescu PS"]);
  });

  it("never finds a colleague's patient, by name or by id", async () => {
    const s = await seed();
    expect(names(await findOwnPatient(s.ctx(s.docA), "Elena Marin"))).toEqual([]);
    expect((await getPatientSummary(s.ctx(s.docA), { patientId: s.ids.elena })).kind).toBe("not_found");
  });

  it("returns both namesakes with their ids and no phone or birth date", async () => {
    const s = await seed();
    const r = await getPatientSummary(s.ctx(s.docA), { name: "Ion Popa" });
    expect(r.kind).toBe("ambiguous");
    if (r.kind !== "ambiguous") return;
    expect(r.candidates.map((c) => c.id).sort()).toEqual([s.ids.popaNew, s.ids.popaOld].sort());
    const text = JSON.stringify(r);
    expect(text).not.toContain("+40722");
    expect(text).not.toMatch(/1950-01-01|1990-12-12/);
  });

  it("reads the chosen namesake by id", async () => {
    const s = await seed();
    const r = await getPatientSummary(s.ctx(s.docA), { patientId: s.ids.popaNew });
    expect(r.kind).toBe("summary");
  });

  it("proposes a booking for the chosen namesake by id, not by name", async () => {
    const s = await seed();
    const byName = await proposeBooking(s.ctx(s.docA), {
      patientName: "Ion Popa",
      startsAtIso: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    });
    expect(byName.ok).toBe(false);
    const byId = await proposeBooking(s.ctx(s.docA), {
      patientId: s.ids.popaOld,
      startsAtIso: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    });
    expect(byId).toMatchObject({ ok: true, proposal: { kind: "booking", patientId: s.ids.popaOld } });
  });

  it("a scripted turn: two namesakes, then the one the doctor meant, by id", async () => {
    const s = await seed();
    let call = 0;
    let chosen = "";
    const scripted: typeof runClaude = async (params) => {
      call++;
      if (call === 1) {
        return {
          content: [{ type: "tool_use", id: "t1", name: "getPatientSummary", input: { name: "Popa Ion" } }],
        } as unknown as Awaited<ReturnType<typeof runClaude>>;
      }
      if (call === 2) {
        // The candidates came back with ids: take the most recent visit.
        const messages = (params as { messages: { content: unknown }[] }).messages;
        const last = JSON.stringify(messages[messages.length - 1].content);
        expect(last).toContain(s.ids.popaNew);
        chosen = s.ids.popaNew;
        return {
          content: [{ type: "tool_use", id: "t2", name: "getPatientSummary", input: { patientId: chosen } }],
        } as unknown as Awaited<ReturnType<typeof runClaude>>;
      }
      return {
        content: [{ type: "text", text: "Ion Popa, văzut săptămâna trecută." }],
      } as unknown as Awaited<ReturnType<typeof runClaude>>;
    };
    const result = await runAssistantTurn(
      s.ctx(s.docA),
      { physicianName: "Dr. A", history: [{ role: "user", content: "Ce are Popa Ion?" }] },
      { runClaudeFn: scripted },
    );
    expect(chosen).toBe(s.ids.popaNew);
    expect(result.cards.map((c) => c.tool)).toContain("getPatientSummary");
    expect(result.text).toContain("Ion Popa");
  });
});
