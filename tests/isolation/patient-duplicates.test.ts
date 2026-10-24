import { randomUUID } from "node:crypto";

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Ticket #12 (spec #1, D14–D15): Posibil duplicat. The system flags a new
// patient that may be someone the cabinet already has; any member flags a
// pair by hand or rejects it («Nu sunt aceeași persoană»), and a rejected
// pair is never proposed again.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { createPatient, listPatients } = await import("@/features/patients/server/actions");
const { registerPatient } = await import("@/features/patients/server/identity");
const { flagDuplicate, rejectDuplicate } = await import("@/features/patients/server/duplicate-actions");
const { listDuplicatesOf } = await import("@/features/patients/server/duplicates");
const { runLaunchCleanup } = await import("@/features/patients/server/launch-cleanup-run");

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(async () => {
  await admin.end();
});

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const mail = () => `pacient.${randomUUID().slice(0, 8)}@example.ro`;

async function cabinet(label: string): Promise<PracticeContext> {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_dup_${label}_${randomUUID().slice(0, 12)}`, name: `Cabinet ${label}`, specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [m] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: `Recepție ${label}` })
    .returning({ id: members.id });
  return { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: "receptionist" };
}

let reception: PracticeContext;
let elsewhere: PracticeContext;

beforeAll(async () => {
  reception = await cabinet("a");
  elsewhere = await cabinet("b");
  state.ctx = reception;
});

async function created(input: Parameters<typeof createPatient>[0]): Promise<string> {
  // The email is one of the Câmpuri minime (#75).
  const r = await createPatient({ email: mail(), ...input });
  if (!r.ok) throw new Error(`expected a new patient, got ${JSON.stringify(r)}`);
  return r.data.id;
}

async function aiCreated(name: string, tel: string): Promise<string> {
  const r = await registerPatient(reception, { name, phone: tel }, { whenUnsure: "create" });
  if (r.kind !== "created") throw new Error(`expected created, got ${JSON.stringify(r)}`);
  return r.id;
}

describe("the system flags a Posibil duplicat", () => {
  it("when the reception AI creates a patient it could not match for sure", async () => {
    const tel = phone();
    const mother = await created({ firstName: "Elena", familyName: "Stan", phone: tel });
    const child = await aiCreated("Ioana Stan", tel);

    const pairs = await listDuplicatesOf(reception, child);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ source: "system", reason: "unsure-match", other: { id: mother } });
    // Seen from both records.
    expect((await listDuplicatesOf(reception, mother))[0]).toMatchObject({ other: { id: child } });
  });

  it("when a new patient has the same phone and a similar name", async () => {
    const tel = phone();
    const father = await created({ firstName: "Ion", familyName: "Marin", phone: tel, dateOfBirth: "1960-05-01" });
    // Same name, other birth date: a person is asked, says «Nu, pacient nou».
    const asked = await createPatient({ email: mail(), firstName: "Ion", familyName: "Marin", phone: tel, dateOfBirth: "1990-05-01" });
    expect(!asked.ok && asked.error.code).toBe("CONFIRM_PATIENT");
    const son = await created({ firstName: "Ion", familyName: "Marin", phone: tel, dateOfBirth: "1990-05-01", confirmedNew: true });

    expect(await listDuplicatesOf(reception, son)).toEqual([
      expect.objectContaining({ source: "system", reason: "same-phone", other: expect.objectContaining({ id: father }) }),
    ]);
  });

  it("when a new patient has the identical name and the same birth date", async () => {
    const first = await created({ firstName: "Doina", familyName: "Lungu", phone: phone(), dateOfBirth: "1975-02-03" });
    const second = await created({ firstName: "Lungu", familyName: "Doina", phone: phone(), dateOfBirth: "1975-02-03" });

    expect((await listDuplicatesOf(reception, second))[0]).toMatchObject({
      reason: "same-name-dob",
      other: { id: first },
    });
  });

  it("but not for a family on one phone", async () => {
    const tel = phone();
    await created({ firstName: "Elena", familyName: "Popa", phone: tel });
    const child = await created({ firstName: "Maria", familyName: "Popa", phone: tel, confirmedNew: true });

    expect(await listDuplicatesOf(reception, child)).toEqual([]);
  });
});

describe("a member flags and rejects", () => {
  it("reception flags two patients by hand", async () => {
    const a = await created({ firstName: "Radu", familyName: "Ene", phone: phone() });
    const b = await created({ firstName: "Raducu", familyName: "Ene", phone: phone() });

    expect(await flagDuplicate({ patientId: a, otherId: b })).toEqual({ ok: true });
    expect((await listDuplicatesOf(reception, b))[0]).toMatchObject({
      source: "member",
      reason: null,
      flaggedBy: reception.memberId,
      other: { id: a },
    });
    // Twice is still one pair.
    const twice = await flagDuplicate({ patientId: b, otherId: a });
    expect(!twice.ok && twice.error.code).toBe("CONFLICT");
    expect(await listDuplicatesOf(reception, a)).toHaveLength(1);
  });

  it("twins: rejected, never proposed again, not even by hand", async () => {
    const tel = phone();
    const parent = { name: "Elena Toma", relation: "mamă" as const, phone: tel };
    const ana = await created({ firstName: "Ana", familyName: "Toma", phone: tel, dateOfBirth: "2015-06-01", guardian: parent });
    // Her twin calls; the AI cannot tell which child: a new patient, flagged.
    const ioana = await aiCreated("Ioana Toma", tel);
    const [pair] = await listDuplicatesOf(reception, ioana);
    expect(pair).toMatchObject({ reason: "unsure-match", other: { id: ana } });

    expect(await rejectDuplicate({ pairId: pair.id })).toEqual({ ok: true });
    expect(await listDuplicatesOf(reception, ana)).toEqual([]);

    const byHand = await flagDuplicate({ patientId: ana, otherId: ioana });
    expect(!byHand.ok && byHand.error.code).toBe("CONFLICT");
    expect(await listDuplicatesOf(reception, ioana)).toEqual([]);
  });

  it("a rejected pair (namesakes born either side of midnight) survives detection again", async () => {
    const tel = phone();
    const parent = { name: "Elena Toma", relation: "mamă" as const, phone: tel };
    const andrei = await created({ firstName: "Andrei", familyName: "Toma", phone: tel, dateOfBirth: "2015-06-01", guardian: parent });
    const twin = await created({
      firstName: "Andrei",
      familyName: "Toma",
      phone: tel,
      dateOfBirth: "2015-06-02",
      guardian: parent,
      confirmedNew: true,
    });
    expect((await listDuplicatesOf(reception, twin))[0]).toMatchObject({ reason: "same-phone" });
    const [pair] = await listDuplicatesOf(reception, twin);
    expect(pair).toMatchObject({ other: { id: andrei } });

    expect(await rejectDuplicate({ pairId: pair.id })).toEqual({ ok: true });
    expect(await listDuplicatesOf(reception, twin)).toEqual([]);

    // Detection runs again (the launch scan, D17): the pair stays rejected.
    await runLaunchCleanup(admin, { apply: true, scope: { practiceIds: [reception.practiceId] } });
    expect(await listDuplicatesOf(reception, twin)).toEqual([]);
    expect(await listDuplicatesOf(reception, andrei)).toEqual([]);

    // Rejecting an already-closed pair is refused.
    const again = await rejectDuplicate({ pairId: pair.id });
    expect(!again.ok && again.error.code).toBe("GONE");
  });

  it("refuses a pair of one patient, and a patient of another cabinet", async () => {
    const mine = await created({ firstName: "Vasile", familyName: "Oprea", phone: phone() });
    const self = await flagDuplicate({ patientId: mine, otherId: mine });
    expect(!self.ok && self.error.code).toBe("VALIDATION");

    state.ctx = elsewhere;
    const theirs = await created({ firstName: "Vasile", familyName: "Oprea", phone: phone() });
    state.ctx = reception;
    const foreign = await flagDuplicate({ patientId: mine, otherId: theirs });
    expect(!foreign.ok && foreign.error.code).toBe("GONE");
  });

  it("another cabinet neither sees nor rejects this cabinet's pairs", async () => {
    const tel = phone();
    await created({ firstName: "Petru", familyName: "Nistor", phone: tel });
    const second = await aiCreated("Ioana Nistor", tel);
    const [pair] = await listDuplicatesOf(reception, second);

    expect(await listDuplicatesOf(elsewhere, second)).toEqual([]);
    state.ctx = elsewhere;
    const rejected = await rejectDuplicate({ pairId: pair.id });
    state.ctx = reception;
    expect(!rejected.ok && rejected.error.code).toBe("GONE");
    expect(await listDuplicatesOf(reception, second)).toHaveLength(1);
  });
});

describe("the Pacienți list", () => {
  it("filters the patients with an open Posibil duplicat", async () => {
    const tel = phone();
    const a = await created({ firstName: "Silvia", familyName: "Barbu", phone: tel });
    const b = await aiCreated("Ilie Barbu", tel);
    const plain = await created({ firstName: "Teodor", familyName: "Barbu", phone: phone() });

    const listed = await listPatients({ duplicates: true, pageSize: 100 });
    if (!listed.ok) throw new Error(JSON.stringify(listed));
    const ids = listed.data.patients.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([a, b]));
    expect(ids).not.toContain(plain);
    expect(listed.data.patients.every((p) => p.possibleDuplicate)).toBe(true);

    const all = await listPatients({ q: "Barbu", pageSize: 100 });
    if (!all.ok) throw new Error(JSON.stringify(all));
    expect(all.data.patients.find((p) => p.id === plain)?.possibleDuplicate).toBe(false);
  });
});
