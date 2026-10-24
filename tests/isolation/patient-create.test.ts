import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Ticket #8 (spec #1, D5–D6, D9, D18): «Pacient nou» goes through Potrivirea
// pacientului. It never makes a second record for a patient the cabinet
// already has, reception creates patients, a CNP is unique in the cabinet.
// Ticket #75 (spec #65): the email is one of the Câmpuri minime, or the
// patient is marked «Fără email» with a reason.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { createPatient } = await import("@/features/patients/server/actions");
const { registerPatient } = await import("@/features/patients/server/identity");
const { EMAIL_REQUIRED } = await import("@/features/patients/newPatientSchema");

let reception: PracticeContext;
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const mail = () => `pacient.${randomUUID().slice(0, 8)}@example.ro`;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_create_${randomUUID().slice(0, 12)}`, name: "Cabinet Pacient Nou", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [m] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepție" })
    .returning({ id: members.id });
  reception = { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: "receptionist" };
  state.ctx = reception;
});

async function row(id: string) {
  return runWithPracticeContext(reception, async (tx) => {
    const [r] = (await tx.execute(sql`
      select full_name, phone, email, no_email_reason, cnp, cnp_valid, sex, date_of_birth::text as date_of_birth
      from tier2.patients where id = ${id}
    `)) as unknown as {
      full_name: string;
      phone: string | null;
      email: string | null;
      no_email_reason: string | null;
      cnp: string | null;
      cnp_valid: boolean | null;
      sex: string | null;
      date_of_birth: string | null;
    }[];
    return r;
  });
}

describe("«Pacient nou»", () => {
  it("reception creates a patient with Câmpurile minime; the CNP fills birth date and sex", async () => {
    const created = await createPatient({ email: mail(), firstName: "Ana", familyName: "Vlad", phone: "0723 456 789", cnp: "2900315123452" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(await row(created.data.id)).toMatchObject({
      full_name: "Ana Vlad",
      phone: "+40723456789",
      cnp: "2900315123452",
      cnp_valid: true,
      sex: "F",
      date_of_birth: "1990-03-15",
    });
    const [account] = (await db1.execute(sql`
      select full_name from tier1.user_accounts where patient_ref = ${created.data.id}
    `)) as unknown as { full_name: string }[];
    expect(account?.full_name).toBe("Ana Vlad");
    const links = await runWithPracticeContext(reception, async (tx) =>
      (await tx.execute(sql`
        select 1 from tier2.practice_patient where patient_id = ${created.data.id}
      `)) as unknown as unknown[],
    );
    expect(links).toHaveLength(1);
  });

  it("a CNP already in the cabinet names its patient instead of failing", async () => {
    const first = await createPatient({ email: mail(), firstName: "Mihai", familyName: "Dinu", phone: phone(), cnp: "1961118234561" });
    expect(first.ok).toBe(true);
    const second = await createPatient({ email: mail(), firstName: "Mihail", familyName: "Dinescu", phone: phone(), cnp: "1961118234561" });
    expect(second.ok).toBe(false);
    if (second.ok || second.error.code !== "EXISTS" || !("patient" in second.error)) {
      throw new Error(`expected EXISTS, got ${JSON.stringify(second)}`);
    }
    expect(second.error.matchedBy).toBe("cnp");
    expect(second.error.message).toBe("Acest CNP este al pacientului Mihai Dinu.");
    if (first.ok) expect(second.error.patient.id).toBe(first.data.id);
  });

  it("finds the patient the AI already booked, instead of a second record", async () => {
    const tel = phone();
    const booked = await registerPatient(reception, { name: "Ion Rusu", phone: tel }, { whenUnsure: "create" });
    expect(booked.kind).toBe("created");
    const again = await createPatient({ email: mail(), firstName: "Ion", familyName: "Rusu", phone: tel.replace("+40", "0") });
    expect(again.ok).toBe(false);
    if (!again.ok && again.error.code === "EXISTS" && "patient" in again.error && booked.kind === "created") {
      expect(again.error.patient.id).toBe(booked.id);
      expect(again.error.matchedBy).toBe("phone-and-name");
    } else {
      throw new Error(`expected EXISTS, got ${JSON.stringify(again)}`);
    }
  });

  it("asks before adding someone on a number that belongs to another patient", async () => {
    const tel = phone();
    await createPatient({ email: mail(), firstName: "Elena", familyName: "Popa", phone: tel });
    const child = { firstName: "Maria", familyName: "Popa", phone: tel, email: mail() };
    const asked = await createPatient(child);
    expect(!asked.ok && asked.error.code).toBe("CONFIRM_PATIENT");
    const confirmed = await createPatient({ ...child, confirmedNew: true });
    expect(confirmed.ok).toBe(true);
  });

  it("accepts a foreign number and a patient without a phone", async () => {
    const foreign = await createPatient({ email: mail(), firstName: "Hans", familyName: "Müller", phone: "+49 151 1234 5678" });
    expect(foreign.ok).toBe(true);
    if (foreign.ok) expect((await row(foreign.data.id)).phone).toBe("+4915112345678");

    const none = await createPatient({ email: mail(), firstName: "Ileana", familyName: "Bratu", noPhone: true });
    expect(none.ok).toBe(true);
    if (none.ok) expect((await row(none.data.id)).phone).toBeNull();

    const missing = await createPatient({ email: mail(), firstName: "Fara", familyName: "Nimic" });
    expect(!missing.ok && missing.error.code).toBe("VALIDATION");
  });

  it("the same CNP may be a patient in another cabinet too (ADR 0001)", async () => {
    const [p2] = await db1
      .insert(practices)
      .values({ clerkOrgId: `org_create2_${randomUUID().slice(0, 12)}`, name: "Alt Cabinet", specialty: "cardiologie" })
      .returning({ id: practices.id });
    const [m2] = await db1
      .insert(members)
      .values({ practiceId: p2.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepție 2" })
      .returning({ id: members.id });
    const cnp = "6051231234569";
    state.ctx = reception;
    expect((await createPatient({ email: mail(), firstName: "Sara", familyName: "Ene", phone: phone(), cnp })).ok).toBe(true);
    state.ctx = { practiceId: p2.id, memberId: m2.id, isAdmin: false, clinicalRole: "receptionist" };
    expect((await createPatient({ email: mail(), firstName: "Sara", familyName: "Ene", phone: phone(), cnp })).ok).toBe(true);
    state.ctx = reception;
  });

  it("two people registering one CNP at once: one record, the other is told whose CNP it is", async () => {
    const cnp = "1850704810012";
    const [a, b] = await Promise.all([
      createPatient({ email: mail(), firstName: "Radu", familyName: "Stoica", phone: phone(), cnp }),
      createPatient({ email: mail(), firstName: "Radu", familyName: "Stoica", phone: phone(), cnp }),
    ]);
    const created = [a, b].filter((r) => r.ok);
    const told = [a, b].filter((r) => !r.ok && r.error.code === "EXISTS");
    expect(created).toHaveLength(1);
    expect(told).toHaveLength(1);
  });

  it("a second phone-less patient with the very same name is a question, not a match", async () => {
    expect((await createPatient({ email: mail(), firstName: "Vasile", familyName: "Lungu", noPhone: true })).ok).toBe(true);
    const again = await createPatient({ email: mail(), firstName: "Vasile", familyName: "Lungu", noPhone: true });
    expect(!again.ok && again.error.code).toBe("CONFIRM_PATIENT");
  });
});

describe("«Pacient nou»: the email (#75)", () => {
  it("is refused without an email or «Fără email»", async () => {
    const missing = await createPatient({ firstName: "Doina", familyName: "Mureșan", phone: phone() });
    expect(missing).toMatchObject({ ok: false, error: { code: "VALIDATION", message: EMAIL_REQUIRED } });
  });

  it("records the email", async () => {
    const created = await createPatient({ firstName: "Raluca", familyName: "Iancu", phone: phone(), email: "raluca.iancu@example.ro" });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(await row(created.data.id)).toMatchObject({ email: "raluca.iancu@example.ro", no_email_reason: null });
    }
  });

  it("«Fără email» keeps the reason on the Fișă", async () => {
    const created = await createPatient({
      firstName: "Gheorghe",
      familyName: "Pavel",
      phone: phone(),
      noEmail: true,
      noEmailReason: "Vârstnic, nu folosește email",
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(await row(created.data.id)).toMatchObject({ email: null, no_email_reason: "Vârstnic, nu folosește email" });
    }
  });

  it("the server holds the rule whatever the form sent", async () => {
    const bare = await registerPatient(reception, { name: "Liviu Ardelean", phone: phone() }, { whenUnsure: "ask" });
    expect(bare).toEqual({ kind: "invalid", message: EMAIL_REQUIRED });
    const blank = await registerPatient(
      reception,
      { name: "Liviu Ardelean", phone: phone(), email: "  ", noEmailReason: " " },
      { whenUnsure: "ask" },
    );
    expect(blank).toEqual({ kind: "invalid", message: EMAIL_REQUIRED });
  });

  it("a patient the cabinet already has is found without asking for the email again", async () => {
    const tel = phone();
    const first = await createPatient({ firstName: "Sorina", familyName: "Marin", phone: tel, email: mail() });
    expect(first.ok).toBe(true);
    const again = await registerPatient(reception, { name: "Sorina Marin", phone: tel }, { whenUnsure: "ask" });
    expect(again.kind).toBe("existing");
  });

  it("the AI books without an email and never marks «Fără email»", async () => {
    const booked = await registerPatient(
      reception,
      { name: "Costel Vasilescu", phone: phone(), noEmailReason: "spus la telefon" },
      { whenUnsure: "create" },
    );
    expect(booked.kind).toBe("created");
    if (booked.kind === "created") {
      expect(await row(booked.id)).toMatchObject({ email: null, no_email_reason: null });
    }
  });
});
