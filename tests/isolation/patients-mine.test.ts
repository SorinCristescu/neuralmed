import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplates, formTemplateVersions, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #130: «Pacienții mei» in Pacienți narrows a Medic's list to their own
// patients, by the same rule as the assistant (own-patients.ts): consulted by
// them, or booked with them in the last 12 months. It combines with the search
// and the other filters; for Recepția it changes nothing.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { listPatients } = await import("@/features/patients/server/actions");
const { ownPatient } = await import("@/features/assistant/server/tools.read");

const DAY = 86_400_000;
let doctor: PracticeContext;
let colleague: PracticeContext;
let reception: PracticeContext;
const ids: Record<string, string> = {};

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_mine_${randomUUID().slice(0, 12)}`, name: "Cabinet Mei", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const member = async (role: "physician" | "receptionist"): Promise<PracticeContext> => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role, displayName: role })
      .returning({ id: members.id });
    return { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: role };
  };
  doctor = await member("physician");
  colleague = await member("physician");
  reception = await member("receptionist");
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: p.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [note] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });

  for (const key of ["consulted", "booked", "old", "colleagues", "consultedNoEmail"]) ids[key] = randomUUID();
  const book = async (physician: PracticeContext, patientRef: string, startsAt: Date) => {
    await db1.insert(appointments).values({
      practiceId: p.id,
      physicianId: physician.memberId,
      visitTypeId: vt.id,
      patientRef,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      status: "booked",
      channel: "staff",
    });
  };

  await runWithPracticeContext(doctor, async (tx) => {
    const rows: [string, string, string | null][] = [
      [ids.consulted, "Ana Consultată MEI", "ana@example.com"],
      [ids.consultedNoEmail, "Dan Consultat MEI", null],
      [ids.booked, "Bogdan Programat MEI", "bogdan@example.com"],
      [ids.old, "Olga Veche MEI", "olga@example.com"],
      [ids.colleagues, "Cornel Coleg MEI", "cornel@example.com"],
    ];
    for (const [id, name, email] of rows) {
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, phone, email, created_by_practice_id)
        values (${id}, ${name}, ${`+4074${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`}, ${email}, ${p.id})
      `);
      await tx.execute(sql`insert into tier2.practice_patient (practice_id, patient_id) values (${p.id}, ${id})`);
    }
    for (const id of [ids.consulted, ids.consultedNoEmail]) {
      await tx.execute(sql`
        insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
        values (${p.id}, ${doctor.memberId}, ${id}, ${note.id}, 'confirmed', now() - interval '20 days')
      `);
    }
  });
  await runWithPracticeContext(colleague, async (tx) => {
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${p.id}, ${colleague.memberId}, ${ids.colleagues}, ${note.id}, 'confirmed', now() - interval '5 days')
    `);
  });
  // Booked with me next week, never seen; seen by nobody, booked with me 13 months ago.
  await book(doctor, ids.booked, new Date(Date.now() + 7 * DAY));
  await book(doctor, ids.old, new Date(Date.now() - 395 * DAY));
  await book(colleague, ids.colleagues, new Date(Date.now() + 2 * DAY));
});

async function names(ctx: PracticeContext, params: Parameters<typeof listPatients>[0]) {
  state.ctx = ctx;
  const r = await listPatients({ q: "MEI", ...params });
  if (!r.ok) throw new Error(r.error.message);
  return r.data.patients.map((p) => p.fullName).sort();
}

describe("«Pacienții mei» in Pacienți (#130)", () => {
  it("keeps the consulted and the booked, drops the old booking and the colleague's", async () => {
    expect(await names(doctor, { mine: true })).toEqual([
      "Ana Consultată MEI",
      "Bogdan Programat MEI",
      "Dan Consultat MEI",
    ]);
  });

  it("is the assistant's rule: the same patients are the doctor's for ownPatient", async () => {
    const own = await Promise.all(Object.values(ids).map(async (id) => [id, (await ownPatient(doctor, id)) !== null] as const));
    const listed = new Set(
      (await (async () => {
        state.ctx = doctor;
        const r = await listPatients({ q: "MEI", mine: true });
        return r.ok ? r.data.patients.map((p) => p.id) : [];
      })()),
    );
    for (const [id, isOwn] of own) expect(listed.has(id)).toBe(isOwn);
  });

  it("combines with the search and with «Lipsește emailul»", async () => {
    expect(await names(doctor, { mine: true, q: "Consultat MEI" })).toEqual(["Dan Consultat MEI"]);
    expect(await names(doctor, { mine: true, missingEmail: true })).toEqual(["Dan Consultat MEI"]);
  });

  it("shows the whole cabinet without it, and for Recepția even with it", async () => {
    const all = ["Ana Consultată MEI", "Bogdan Programat MEI", "Cornel Coleg MEI", "Dan Consultat MEI", "Olga Veche MEI"];
    expect(await names(doctor, {})).toEqual(all);
    expect(await names(reception, { mine: true })).toEqual(all);
  });

  it("gives the colleague their own patient only", async () => {
    expect(await names(colleague, { mine: true })).toEqual(["Cornel Coleg MEI"]);
  });
});
