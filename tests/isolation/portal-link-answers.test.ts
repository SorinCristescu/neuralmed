import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { ensurePatientAccount, type AccountStore } from "@/features/portal/server/account-provision";
import { answerLinkQuestions, listLinkQuestions } from "@/features/portal/server/link-answers";
import { listPortalFamily } from "@/features/portal/server/practices";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPatientContext, runWithPracticeContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Ticket #83: the account a cabinet's registration creates, and who the
// Pacienți on its email are. One adult links by itself, at every cabinet; a
// family is asked „eu / în grija mea / nu-l cunosc”, and „nu-l cunosc” leaves
// Recepția a task. Nobody can claim a record that is not on their own
// verified email.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const mail = () => `fam_${randomUUID().slice(0, 8)}@example.com`;
const account = (email: string): PatientPortalContext => ({ clerkUserId: `user_link_${randomUUID().slice(0, 12)}`, email });

async function cabinet(name: string): Promise<PracticeContext> {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_la_${randomUUID().slice(0, 12)}`, name, specialty: "pediatrie" }).returning({ id: practices.id });
  return { practiceId: p.id, memberId: randomUUID(), isAdmin: false, clinicalRole: "physician" };
}

async function patient(at: PracticeContext, fullName: string, email: string, dateOfBirth: string | null) {
  const id = randomUUID();
  await runWithPracticeContext(at, (tx) =>
    tx.execute(sql`
      insert into tier2.patients (id, full_name, email, date_of_birth, created_by_practice_id)
      values (${id}, ${fullName}, ${email}, ${dateOfBirth}::date, ${at.practiceId})
    `),
  );
  return id;
}

const names = async (ctx: PatientPortalContext) => (await listPortalFamily(ctx)).map((p) => [p.fullName, p.relation]);

describe("linking by the verified email (#83)", () => {
  it("links one adult by itself, at every cabinet that registered them", async () => {
    const email = mail();
    const [a, b] = [await cabinet("Cardio LA"), await cabinet("Derma LA")];
    await patient(a, "Ana Popescu", email, "1985-03-12");
    await patient(b, "Popescu Ana", email, null);
    const ctx = account(email);
    expect(await listLinkQuestions(ctx)).toEqual([]);
    const family = await listPortalFamily(ctx);
    expect(family.map((p) => p.relation)).toEqual(["self", "self"]);
    expect(family.flatMap((p) => p.practices.map((c) => c.name)).sort()).toEqual(["Cardio LA", "Derma LA"]);
  });

  it("asks about a lone minor instead of making the child the holder", async () => {
    const email = mail();
    await patient(await cabinet("Pedia LA"), "Matei Popescu", email, "2019-05-01");
    const ctx = account(email);
    expect((await listLinkQuestions(ctx)).map((q) => q.fullName)).toEqual(["Matei Popescu"]);
    expect(await names(ctx)).toEqual([]);
  });

  it("asks about a family, and records eu, în grija mea and nu-l cunosc", async () => {
    const email = mail();
    const at = await cabinet("Familie LA");
    await patient(at, "Ana Ionescu", email, "1980-01-01");
    await patient(at, "Matei Ionescu", email, "2018-01-01");
    const stranger = await patient(at, "Vasile Străin", email, "1950-01-01");
    const ctx = account(email);

    const questions = await listLinkQuestions(ctx);
    expect(questions.map((q) => q.fullName).sort()).toEqual(["Ana Ionescu", "Matei Ionescu", "Vasile Străin"]);
    const key = (n: string) => questions.find((q) => q.fullName === n)!.key;

    // Two people cannot both be „eu”.
    expect(await answerLinkQuestions(ctx, [{ key: key("Ana Ionescu"), answer: "self" }, { key: key("Matei Ionescu"), answer: "self" }])).toMatchObject({ ok: false });

    expect(
      await answerLinkQuestions(ctx, [
        { key: key("Ana Ionescu"), answer: "self" },
        { key: key("Matei Ionescu"), answer: "care" },
        { key: key("Vasile Străin"), answer: "unknown" },
      ]),
    ).toEqual({ ok: true });
    expect(await names(ctx)).toEqual([
      ["Ana Ionescu", "self"],
      ["Matei Ionescu", "care"],
    ]);
    // Nothing is asked twice, and the refused record stays out of the account.
    expect(await listLinkQuestions(ctx)).toEqual([]);

    // Recepția of that cabinet has the task to correct the email.
    const [task] = await admin`select source, detail from tier2.tasks where patient_id = ${stranger}`;
    expect(task.source).toBe("portal_link");
    expect(task.detail.reason).toBe("Email greșit la pacient: Vasile Străin");
  });

  it("adds the holder's record at a new cabinet by itself", async () => {
    const email = mail();
    await patient(await cabinet("Prima LA"), "Ion Vlad", email, "1970-02-02");
    const ctx = account(email);
    expect(await names(ctx)).toEqual([["Ion Vlad", "self"]]);
    await patient(await cabinet("A doua LA"), "Ion Vlad", email, "1970-02-02");
    expect(await names(ctx)).toEqual([
      ["Ion Vlad", "self"],
      ["Ion Vlad", "self"],
    ]);
  });

  it("never lets an account claim a record on someone else's email", async () => {
    const victim = await patient(await cabinet("Altul LA"), "Elena Alta", mail(), "1990-01-01");
    const attacker = account(mail());
    const [row] = await runWithPatientContext(attacker, (tx) =>
      tx.execute(sql`select tier2.portal_answer_link(${victim}, 'care') as ok`),
    ) as unknown as { ok: boolean }[];
    expect(row.ok).toBe(false);
    expect(await names(attacker)).toEqual([]);
  });
});

describe("the account a registration creates (#83)", () => {
  function fakeStore() {
    const users = new Map<string, { id: string; welcomed: boolean }>();
    const store: AccountStore = {
      findByEmail: async (email) => users.get(email) ?? null,
      create: async ({ email }) => {
        const u = { id: `user_${randomUUID().slice(0, 8)}`, welcomed: false };
        users.set(email, u);
        return u;
      },
      markWelcomed: async (id) => {
        for (const u of users.values()) if (u.id === id) u.welcomed = true;
      },
    };
    return { store, users };
  }

  it("creates one account per email and welcomes it once, from any cabinet", async () => {
    const email = mail();
    const [a, b] = [await cabinet("Unu LA"), await cabinet("Doi LA")];
    const first = await patient(a, "Dan Pop", email, null);
    const second = await patient(b, "Dan Pop", email, null);
    const { store, users } = fakeStore();
    const sent: { to: string; subject: string }[] = [];
    const send = async (m: { to: string; subject: string }) => (sent.push(m), true);

    expect(await ensurePatientAccount({ practiceId: a.practiceId, patientId: first }, { accounts: store, send, enabled: true })).toBe("welcomed");
    expect(await ensurePatientAccount({ practiceId: b.practiceId, patientId: second }, { accounts: store, send, enabled: true })).toBe("already_welcomed");
    expect(users.size).toBe(1);
    expect(sent.map((m) => [m.to, m.subject])).toEqual([[email, "Unu LA: contul dumneavoastră în portalul pacientului"]]);
  });

  it("does nothing while switched off", async () => {
    const at = await cabinet("Oprit LA");
    const id = await patient(at, "Oprit Pop", mail(), null);
    const { store, users } = fakeStore();
    expect(await ensurePatientAccount({ practiceId: at.practiceId, patientId: id }, { accounts: store, send: async () => true, enabled: false })).toBe("off");
    expect(users.size).toBe(0);
  });
});
