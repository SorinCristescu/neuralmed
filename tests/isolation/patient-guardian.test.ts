import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Ticket #9 (spec #1, D10): a minor is registered with an Aparținător, whose
// phone is the child's; the Fișa records one later; the messages read who to
// address.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { createPatient } = await import("@/features/patients/server/actions");
const { setGuardian } = await import("@/features/patients/server/guardian-actions");
const { readMessageSubject } = await import("@/features/patients/server/messageSubject");

let reception: PracticeContext;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_minor_${randomUUID().slice(0, 12)}`, name: "Cabinet Pediatrie", specialty: "pediatrie" })
    .returning({ id: practices.id });
  const [m] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepție" })
    .returning({ id: members.id });
  reception = { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: "receptionist" };
  state.ctx = reception;
});

const phone = () => `07${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const mail = () => `pacient.${randomUUID().slice(0, 8)}@example.ro`;

async function row(id: string) {
  const [r] = await runWithPracticeContext(reception, async (tx) =>
    (await tx.execute(sql`select phone, legal_guardian from tier2.patients where id = ${id}`)) as unknown as {
      phone: string | null;
      legal_guardian: { name: string; relation: string; phone: string } | null;
    }[],
  );
  return r;
}

describe("Minori și Aparținător", () => {
  it("a minor without an Aparținător is refused", async () => {
    const r = await createPatient({ email: mail(), firstName: "Andrei", familyName: "Pop", dateOfBirth: "2016-04-02", phone: phone() });
    expect(!r.ok && r.error.code).toBe("VALIDATION");
  });

  it("with one, the child's phone is the Aparținător's, in the one format", async () => {
    const tel = phone();
    const r = await createPatient({
      email: mail(),
      firstName: "Ioana",
      familyName: "Marin",
      dateOfBirth: "2015-09-09",
      guardian: { name: "Dan Marin", relation: "tată", phone: tel },
    });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const e164 = `+40${tel.slice(1)}`;
    expect(await row(r.data.id)).toEqual({
      phone: e164,
      legal_guardian: { name: "Dan Marin", relation: "tată", phone: e164 },
    });
    // What the messages read: the child by first name, the Aparținător to greet.
    expect(await readMessageSubject(reception.practiceId, r.data.id)).toEqual({ child: "Ioana", guardianName: "Dan Marin" });
  });

  it("Recepția records an Aparținător on the Fișa; a child with no phone takes theirs", async () => {
    const id = randomUUID();
    await runWithPracticeContext(reception, (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, first_name, family_name, date_of_birth, created_by_practice_id)
        values (${id}, 'Luca Ene', 'Luca', 'Ene', '2018-01-01'::date, ${reception.practiceId})
      `),
    );
    const tel = phone();
    expect(await setGuardian({ patientId: id, guardian: { name: "Ana Ene", relation: "mamă", phone: tel } })).toEqual({ ok: true });
    expect(await row(id)).toMatchObject({ phone: `+40${tel.slice(1)}`, legal_guardian: { name: "Ana Ene", relation: "mamă" } });
  });

  it("a new Aparținător takes over the phone that was the old one's; a child's own number stays", async () => {
    const first = phone();
    const r = await createPatient({
      email: mail(),
      firstName: "Sara",
      familyName: "Dinu",
      dateOfBirth: "2017-03-03",
      guardian: { name: "Ion Dinu", relation: "tată", phone: first },
    });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const next = phone();
    await setGuardian({ patientId: r.data.id, guardian: { name: "Maria Dinu", relation: "mamă", phone: next } });
    expect((await row(r.data.id)).phone).toBe(`+40${next.slice(1)}`);

    const own = phone();
    const teen = await createPatient({
      email: mail(),
      firstName: "Matei",
      familyName: "Dinu",
      dateOfBirth: "2010-03-03",
      phone: own,
      guardian: { name: "Ion Dinu", relation: "tată", phone: first },
      confirmedNew: true,
    });
    if (!teen.ok) throw new Error(JSON.stringify(teen));
    await setGuardian({ patientId: teen.data.id, guardian: { name: "Maria Dinu", relation: "mamă", phone: next } });
    expect((await row(teen.data.id)).phone).toBe(`+40${own.slice(1)}`);
  });

  it("a child on the mother's number: asked once, then registered with her as Aparținător", async () => {
    const tel = phone();
    const mother = await createPatient({ email: mail(), firstName: "Elena", familyName: "Rusu", dateOfBirth: "1985-05-05", phone: tel });
    expect(mother.ok).toBe(true);
    const child = {
      email: mail(),
      firstName: "Maria",
      familyName: "Rusu",
      dateOfBirth: "2016-06-06",
      guardian: { name: "Elena Rusu", relation: "mamă" as const, phone: tel },
    };
    const asked = await createPatient(child);
    expect(!asked.ok && asked.error.code).toBe("CONFIRM_PATIENT");
    const created = await createPatient({ ...child, confirmedNew: true });
    if (!created.ok) throw new Error(JSON.stringify(created));
    expect((await row(created.data.id)).legal_guardian).toMatchObject({ name: "Elena Rusu", relation: "mamă" });
  });

  it("an adult's messages stay as they are", async () => {
    const r = await createPatient({ email: mail(), firstName: "Mihai", familyName: "Stan", dateOfBirth: "1980-01-01", phone: phone() });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(await readMessageSubject(reception.practiceId, r.data.id)).toBeNull();
  });
});
