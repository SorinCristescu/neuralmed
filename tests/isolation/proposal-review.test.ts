import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { listPendingProposals, reviewProposalForContext } from "@/features/patients/server/declarations-review";
import { registerPatient } from "@/features/patients/server/identity";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Ticket #11 (spec #1, D12): a Propunere de modificare applies whole — name,
// CNP, birth date, phone, email included — after the reviewer saw old → new.
// Recepția (and an admin without a role) decides identity; a clinical
// proposal waits for the physician. The family doctor is saved even for a
// patient the cabinet never linked explicitly.

let reception: PracticeContext;
let physician: PracticeContext;
let practiceId: string;
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_prop_${randomUUID().slice(0, 12)}`, name: "Cabinet Propuneri", specialty: "cardiologie" })
    .returning({ id: practices.id });
  practiceId = p.id;
  const [r, d] = await db1
    .insert(members)
    .values([
      { practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepție" },
      { practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Medic" },
    ])
    .returning({ id: members.id });
  reception = { practiceId, memberId: r.id, isAdmin: false, clinicalRole: "receptionist" };
  physician = { practiceId, memberId: d.id, isAdmin: false, clinicalRole: "physician" };
});

async function newPatient(name: string): Promise<string> {
  const r = await registerPatient(reception, { name, phone: phone() }, { whenUnsure: "create" });
  if (r.kind !== "created") throw new Error(JSON.stringify(r));
  return r.id;
}

async function propose(patientId: string, target: string, payload: Record<string, unknown>): Promise<string> {
  const id = randomUUID();
  await runWithPracticeContext(physician, (tx) =>
    tx.execute(sql`
      insert into tier2.patient_proposed_update (id, patient_id, practice_id, target, payload, status)
      values (${id}, ${patientId}, ${practiceId}, ${target}, ${JSON.stringify(payload)}::jsonb, 'pending')
    `),
  );
  return id;
}

async function record(patientId: string) {
  const [row] = await runWithPracticeContext(physician, async (tx) =>
    (await tx.execute(sql`
      select p.first_name, p.family_name, p.full_name, p.cnp, p.cnp_valid, p.sex,
             p.date_of_birth::text as date_of_birth, p.phone, p.email, pp.family_doctor
      from tier2.patients p
      left join tier2.practice_patient pp on pp.patient_id = p.id and pp.practice_id = ${practiceId}
      where p.id = ${patientId}
    `)) as unknown as Record<string, unknown>[],
  );
  return row;
}

async function status(proposalId: string): Promise<string> {
  const [row] = await runWithPracticeContext(physician, async (tx) =>
    (await tx.execute(sql`select status from tier2.patient_proposed_update where id = ${proposalId}`)) as unknown as {
      status: string;
    }[],
  );
  return row.status;
}

describe("a Propunere de modificare applies whole", () => {
  it("Recepția sees old → new and accepts the name, CNP, phone and email", async () => {
    const patientId = await newPatient("Ioana Pop");
    const proposalId = await propose(patientId, "demographics", {
      source: "portal",
      familyName: "Pop-Marin",
      cnp: "2900315123452",
      phone: "0723 111 222",
      email: "Ioana.Pop@example.com",
      familyDoctor: "Dr. Ene",
    });

    const [pending] = await listPendingProposals(reception, patientId);
    expect(pending.id).toBe(proposalId);
    expect(pending.diff).toEqual(
      expect.arrayContaining([
        { label: "Nume", before: "Pop", after: "Pop-Marin" },
        { label: "CNP", before: null, after: "2900315123452" },
        { label: "Telefon", before: expect.any(String), after: "+40723111222" },
      ]),
    );

    expect(await reviewProposalForContext(reception, { proposalId, decision: "accepted" })).toMatchObject({ ok: true });
    expect(await record(patientId)).toMatchObject({
      first_name: "Ioana",
      family_name: "Pop-Marin",
      full_name: "Ioana Pop-Marin",
      cnp: "2900315123452",
      cnp_valid: true,
      sex: "F",
      date_of_birth: "1990-03-15",
      phone: "+40723111222",
      email: "ioana.pop@example.com",
      family_doctor: "Dr. Ene",
    });
    expect(await status(proposalId)).toBe("accepted");
    // The contact the automations read (tier1) follows.
    const [account] = (await db1.execute(sql`
      select full_name, phone, email from tier1.user_accounts where patient_ref = ${patientId}
    `)) as unknown as { full_name: string; phone: string | null; email: string | null }[];
    expect(account).toEqual({ full_name: "Ioana Pop-Marin", phone: "+40723111222", email: "ioana.pop@example.com" });
  });

  it("saves the family doctor of a patient the cabinet never linked explicitly", async () => {
    const patientId = randomUUID();
    await runWithPracticeContext(physician, (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, phone, created_by_practice_id)
        values (${patientId}, 'Vechi Pacient', ${phone()}, ${practiceId})
      `),
    );
    const proposalId = await propose(patientId, "demographics", { familyDoctor: "Dr. Stan" });

    expect(await reviewProposalForContext(reception, { proposalId, decision: "accepted" })).toMatchObject({ ok: true });
    expect((await record(patientId)).family_doctor).toBe("Dr. Stan");
  });

  it("a CNP another patient of the cabinet holds is named, and nothing is applied", async () => {
    const holder = await newPatient("Mihai Dinu");
    const holderProposal = await propose(holder, "demographics", { cnp: "1961118234561" });
    await reviewProposalForContext(reception, { proposalId: holderProposal, decision: "accepted" });

    const patientId = await newPatient("Mihail Dinescu");
    const proposalId = await propose(patientId, "demographics", { cnp: "1961118234561", familyName: "Dinescul" });
    const result = await reviewProposalForContext(reception, { proposalId, decision: "accepted" });
    expect(result).toEqual({ ok: false, code: "CONFLICT", error: "Acest CNP este al pacientului Mihai Dinu." });
    expect(await record(patientId)).toMatchObject({ family_name: "Dinescu", cnp: null });
    expect(await status(proposalId)).toBe("pending");
  });

  it("an invalid value refuses the whole proposal", async () => {
    const patientId = await newPatient("Radu Ene");
    const proposalId = await propose(patientId, "demographics", { familyName: "Enescu", phone: "12" });
    expect(await reviewProposalForContext(reception, { proposalId, decision: "accepted" })).toMatchObject({
      ok: false,
      code: "VALIDATION",
    });
    expect((await record(patientId)).family_name).toBe("Ene");
  });
});

describe("who decides", () => {
  it("a clinical proposal waits for the physician: Recepția neither sees nor decides it", async () => {
    const patientId = await newPatient("Ana Vlad");
    const proposalId = await propose(patientId, "allergy", { allergen: "penicilină" });

    expect((await listPendingProposals(reception, patientId)).map((p) => p.id)).not.toContain(proposalId);
    expect(await reviewProposalForContext(reception, { proposalId, decision: "rejected", note: "nu" })).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await status(proposalId)).toBe("pending");

    expect((await listPendingProposals(physician, patientId)).map((p) => p.id)).toContain(proposalId);
    expect(await reviewProposalForContext(physician, { proposalId, decision: "rejected", note: "Verificat la consult." })).toMatchObject({
      ok: true,
    });
  });

  it("an admin without a role decides identity; a member without a role does not", async () => {
    const patientId = await newPatient("Doru Matei");
    const proposalId = await propose(patientId, "demographics", { citizenship: "Română" });
    const noRole: PracticeContext = { ...reception, clinicalRole: "none" };
    expect(await reviewProposalForContext(noRole, { proposalId, decision: "accepted" })).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    const admin: PracticeContext = { ...noRole, isAdmin: true };
    expect(await reviewProposalForContext(admin, { proposalId, decision: "accepted" })).toMatchObject({ ok: true });
  });
});
