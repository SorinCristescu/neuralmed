import { createHash, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { confirmPortalIdentity, portalLinkState } from "@/features/patients/server/account-link";
import { createSystemTask, listOpenTasksForContext, resolveTaskForContext } from "@/features/tasks/server/tasks";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithAuditedPatientContext,
  runWithPracticeContext,
  type PatientPortalContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Ticket #15 (spec #1, D13): Legarea contului din portal. One record on the
// verified contact links by itself; a family on one phone is asked for the
// name and birth date, and only the record they fit is linked; nothing
// fitting links nothing, and Recepția gets a task.

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

let practiceId: string;
let reception: PracticeContext;
let physician: PracticeContext;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_link_${randomUUID().slice(0, 12)}`, name: "Cabinet Legare", specialty: "pediatrie" })
    .returning({ id: practices.id });
  practiceId = p.id;
  const [m] = await db1
    .insert(members)
    .values({ practiceId, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepție" })
    .returning({ id: members.id });
  reception = { practiceId, memberId: m.id, isAdmin: false, clinicalRole: "receptionist" };
  physician = { practiceId, memberId: randomUUID(), isAdmin: false, clinicalRole: "physician" };
});

async function patient(fullName: string, tel: string, dateOfBirth: string): Promise<string> {
  const id = randomUUID();
  await runWithPracticeContext(physician, (tx) =>
    tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, date_of_birth, created_by_practice_id)
      values (${id}, ${fullName}, ${tel}, ${dateOfBirth}::date, ${practiceId})
    `),
  );
  return id;
}

function portal(tel: string): PatientPortalContext {
  return { clerkUserId: `user_portal_${randomUUID().slice(0, 12)}`, phoneHash: sha256(tel), phone: tel };
}

/** The record the portal opens for this account (and links on first sign-in). */
const opened = (ctx: PatientPortalContext) =>
  runWithAuditedPatientContext(ctx, { action: "portal.read", resourceTable: "tier2.patients" }, async (_tx, p) => p.id);

async function linkedTo(id: string): Promise<string | null> {
  const [r] = await runWithPracticeContext(physician, async (tx) =>
    (await tx.execute(sql`select clerk_user_id from tier2.patients where id = ${id}`)) as unknown as {
      clerk_user_id: string | null;
    }[],
  );
  return r.clerk_user_id;
}

const portalTasks = async () =>
  (await listOpenTasksForContext(reception)).filter((t) => t.source === "portal_link");

describe("Legarea contului din portal", () => {
  it("the one record on the verified phone links by itself", async () => {
    const tel = phone();
    const ion = await patient("Ion Vasile", tel, "1970-01-15");
    const account = portal(tel);

    expect(await opened(account)).toBe(ion);
    expect(await portalLinkState(account)).toBe("linked");
  });

  it("a family on one phone: the mother's account never opens the child's record", async () => {
    const tel = phone();
    const mother = await patient("Elena Pop", tel, "1980-03-02");
    const child = await patient("Maria Pop", tel, "2014-09-10");
    const account = portal(tel);

    // Nothing is linked until she says who she is.
    expect(await opened(account)).toBeNull();
    expect(await portalLinkState(account)).toBe("ask");

    expect(await confirmPortalIdentity(account, { fullName: "Pop Elena", dateOfBirth: "1980-03-02" })).toEqual({
      kind: "linked",
    });
    expect(await opened(account)).toBe(mother);
    expect(await linkedTo(child)).toBeNull();
  });

  it("a family split across two cabinets is asked too", async () => {
    const tel = phone();
    const [other] = await db1
      .insert(practices)
      .values({ clerkOrgId: `org_link_b_${randomUUID().slice(0, 12)}`, name: "Medic de familie", specialty: "medicina de familie" })
      .returning({ id: practices.id });
    // The child's record (pediatrician) is the older one.
    const child = await patient("Ana Dinu", tel, "2016-02-02");
    const motherElsewhere = randomUUID();
    await runWithPracticeContext({ ...physician, practiceId: other.id }, (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, phone, date_of_birth, created_by_practice_id)
        values (${motherElsewhere}, 'Irina Dinu', ${tel}, '1985-04-04'::date, ${other.id})
      `),
    );
    const account = portal(tel);

    expect(await opened(account)).toBeNull();
    expect(await linkedTo(child)).toBeNull();
    expect(await portalLinkState(account)).toBe("ask");
  });

  it("a record without a birth date is never linked on the name alone", async () => {
    const tel = phone();
    const nodob = randomUUID();
    await runWithPracticeContext(physician, (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, phone, created_by_practice_id)
        values (${nodob}, 'Victor Neagu', ${tel}, ${practiceId})
      `),
    );
    await patient("Victoria Neagu", tel, "1990-07-07");
    const account = portal(tel);

    expect(await confirmPortalIdentity(account, { fullName: "Victor Neagu", dateOfBirth: "1960-01-01" })).toMatchObject({
      kind: "contact",
    });
    expect(await linkedTo(nodob)).toBeNull();
  });

  it("nothing fits: nothing is linked, «Cabinetul vă va contacta», and Recepția gets one task", async () => {
    const tel = phone();
    const father = await patient("Dan Rusu", tel, "1975-05-05");
    const son = await patient("Andrei Rusu", tel, "2010-10-10");
    const account = portal(tel);
    const before = (await portalTasks()).length;

    expect(await confirmPortalIdentity(account, { fullName: "Dan Rusu", dateOfBirth: "1976-05-05" })).toEqual({
      kind: "contact",
      triesLeft: 2,
    });
    expect(await linkedTo(father)).toBeNull();
    expect(await linkedTo(son)).toBeNull();
    expect(await portalLinkState(account)).toBe("retry");

    const tasks = await portalTasks();
    expect(tasks).toHaveLength(before + 1);
    const task = tasks.find((t) => JSON.stringify(t.detail).includes("„Dan Rusu”, n. 05.05.1976"));
    expect(task?.detail).toMatchObject({ patientPhone: tel });
    expect(String(task?.detail.details)).toContain("Andrei Rusu");

    // A second slip the same day adds no task; the right answer still links.
    await confirmPortalIdentity(account, { fullName: "Dan Rus", dateOfBirth: "1975-05-05" });
    expect(await portalTasks()).toHaveLength(before + 1);
    expect(await confirmPortalIdentity(account, { fullName: "Dan Rusu", dateOfBirth: "1975-05-05" })).toEqual({
      kind: "linked",
    });
    expect(await opened(account)).toBe(father);
    expect(await linkedTo(son)).toBeNull();

    // Recepția resolves the task.
    expect(await resolveTaskForContext(reception, { taskId: task!.id, resolution: "done" })).toMatchObject({ ok: true });
    expect((await portalTasks()).find((t) => t.id === task!.id)).toBeUndefined();
  });

  it("three slips a day, then only «Cabinetul vă va contacta»", async () => {
    const tel = phone();
    const mother = await patient("Oana Matei", tel, "1982-08-08");
    await patient("Luca Matei", tel, "2012-12-12");
    const account = portal(tel);
    for (const left of [2, 1, 0]) {
      expect(await confirmPortalIdentity(account, { fullName: "Oana Mateescu", dateOfBirth: "1982-08-08" })).toEqual({
        kind: "contact",
        triesLeft: left,
      });
    }
    expect(await portalLinkState(account)).toBe("contact");
    expect(await confirmPortalIdentity(account, { fullName: "Oana Matei", dateOfBirth: "1982-08-08" })).toEqual({
      kind: "contact",
      triesLeft: 0,
    });
    expect(await linkedTo(mother)).toBeNull();
  });

  it("only Recepția and the assistants see the task, not the physician; Recepția sees no clinical task", async () => {
    const tasks = await listOpenTasksForContext(physician);
    expect(tasks.filter((t) => t.source === "portal_link")).toEqual([]);

    const { taskId } = await createSystemTask({
      practiceId,
      assigneeRole: "assistant",
      source: "urgency_triage",
      detail: { reason: "durere în piept" },
    });
    expect((await listOpenTasksForContext(reception)).map((t) => t.id)).not.toContain(taskId);
  });
});
