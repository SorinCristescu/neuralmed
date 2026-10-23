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
    const r = await createPatient({ firstName: "Andrei", familyName: "Pop", dateOfBirth: "2016-04-02", phone: phone() });
    expect(!r.ok && r.error.code).toBe("VALIDATION");
  });

  it("with one, the child's phone is the Aparținător's, in the one format", async () => {
    const tel = phone();
    const r = await createPatient({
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

  it("an adult's messages stay as they are", async () => {
    const r = await createPatient({ firstName: "Mihai", familyName: "Stan", dateOfBirth: "1980-01-01", phone: phone() });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(await readMessageSubject(reception.practiceId, r.data.id)).toBeNull();
  });
});
