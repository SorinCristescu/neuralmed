import { createHash, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listPortalAppointments } from "@/features/portal/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPatientContext, runWithPracticeContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #142: the portal's Programări tab lists every appointment of the
// account's Pacienți (#82), at every cabinet, and nobody else's.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const account = (tel: string): PatientPortalContext => ({ clerkUserId: `user_appts_${randomUUID().slice(0, 12)}`, phoneHash: sha256(tel), phone: tel });

async function cabinet(name: string) {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_pa_${randomUUID().slice(0, 12)}`, name, specialty: "pediatrie" }).returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: `Dr. ${name}` })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: `Consultație ${name}`, specialty: "pediatrie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };
  return { ctx, vt: vt.id };
}

async function patient(at: PracticeContext, fullName: string, tel: string | null) {
  const id = randomUUID();
  await runWithPracticeContext(at, (tx) =>
    tx.execute(sql`insert into tier2.patients (id, full_name, phone, created_by_practice_id) values (${id}, ${fullName}, ${tel}, ${at.practiceId})`),
  );
  return id;
}

async function book(c: { ctx: PracticeContext; vt: string }, patientRef: string, inDays: number) {
  const startsAt = new Date(Date.now() + inDays * 86_400_000);
  await db1.insert(appointments).values({
    practiceId: c.ctx.practiceId,
    physicianId: c.ctx.memberId,
    visitTypeId: c.vt,
    patientRef,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 30 * 60_000),
    status: "booked",
    channel: "staff",
  });
}

let parent: PatientPortalContext;
let parentId: string;
let childId: string;
let strangerId: string;

beforeAll(async () => {
  const cardio = await cabinet("Cardio PA");
  const pedia = await cabinet("Pedia PA");
  const tel = phone();
  parentId = await patient(cardio.ctx, "Ana PA", tel);
  childId = await patient(pedia.ctx, "Matei PA", null);
  strangerId = await patient(pedia.ctx, "Străin PA", phone());
  parent = account(tel);
  // First sign-in binds the holder; a cabinet links the child (#82, #84).
  await runWithAuditedPatientContext(parent, { action: "portal.read", resourceTable: "tier2.patients" }, async () => null);
  await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via) values (${parent.clerkUserId}, ${childId}, 'care', 'staff')`;

  await book(cardio, parentId, 2);
  await book(pedia, childId, 5);
  await book(pedia, strangerId, 3);
});

describe("the portal's Programări (#142)", () => {
  it("lists the family's appointments at every cabinet, soonest first", async () => {
    const list = await listPortalAppointments(parent);
    expect(list.map((a) => [a.patientId, a.practiceName, a.physicianName])).toEqual([
      [parentId, "Cardio PA", "Dr. Cardio PA"],
      [childId, "Pedia PA", "Dr. Pedia PA"],
    ]);
  });

  it("never lists a patient the account is not linked to", async () => {
    const ids = (await listPortalAppointments(parent)).map((a) => a.patientId);
    expect(ids).not.toContain(strangerId);
  });

  it("gives another account nothing", async () => {
    expect(await listPortalAppointments(account(phone()))).toEqual([]);
  });
});
