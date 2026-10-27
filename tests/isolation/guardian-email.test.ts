import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #84: the Aparținător has an email of their own on the child's Fișă.
// Every email about the child goes there, and the Aparținător's portal
// account sees the child at „Persoane în grijă”, until the Fișă names
// someone else.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { createPatient } = await import("@/features/patients/server/actions");
const { setGuardian } = await import("@/features/patients/server/guardian-actions");
const { loadAppointmentEmailContext } = await import("@/features/schedule/server/confirmation");
const { listPortalFamily } = await import("@/features/portal/server/practices");

let reception: PracticeContext;
let physicianId: string;
let visitTypeId: string;

beforeAll(async () => {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_ge_${randomUUID().slice(0, 12)}`, name: "Pediatrie GE", specialty: "pediatrie" })
    .returning({ id: practices.id });
  const [m] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Ene" })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consult", specialty: "pediatrie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
  reception = { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: "receptionist" };
  physicianId = m.id;
  visitTypeId = vt.id;
  state.ctx = reception;
});

const phone = () => `07${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const mail = (who: string) => `${who}.${randomUUID().slice(0, 8)}@example.ro`;
const account = (email: string): PatientPortalContext => ({ clerkUserId: `user_ge_${randomUUID().slice(0, 12)}`, email });
const family = async (ctx: PatientPortalContext) => (await listPortalFamily(ctx)).map((p) => [p.fullName, p.relation]);

async function row(id: string) {
  const [r] = await runWithPracticeContext(reception, async (tx) =>
    (await tx.execute(sql`
      select email, message_email, no_email_reason, legal_guardian from tier2.patients where id = ${id}
    `)) as unknown as {
      email: string | null;
      message_email: string | null;
      no_email_reason: string | null;
      legal_guardian: { email?: string } | null;
    }[],
  );
  return r;
}

async function child(guardianEmail: string, ownEmail = "") {
  const r = await createPatient({
    email: ownEmail,
    firstName: "Matei",
    familyName: `Ionescu${randomUUID().slice(0, 4)}`,
    dateOfBirth: "2017-03-03",
    guardian: { name: "Ana Ionescu", relation: "mamă", phone: phone(), email: guardianEmail },
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data.id;
}

async function appointmentFor(patientRef: string) {
  const startsAt = new Date(Date.now() + 3 * 86_400_000);
  const [a] = await db1
    .insert(appointments)
    .values({
      practiceId: reception.practiceId,
      physicianId,
      visitTypeId,
      patientRef,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 1800_000),
      status: "booked",
      channel: "staff",
    })
    .returning({ id: appointments.id });
  return a.id;
}

describe("the Aparținător's own email (#84)", () => {
  it("a minor registers with the Aparținător's email in place of their own", async () => {
    const email = mail("Ana.Mama").replace("ana", "Ana");
    const id = await child(email);
    const r = await row(id);
    expect(r.email).toBeNull();
    expect(r.legal_guardian?.email).toBe(email.toLowerCase());
    expect(r.message_email).toBe(email.toLowerCase());
  });

  it("the emails about the child go to the Aparținător, even when the child has one", async () => {
    const guardian = mail("tata");
    const id = await child(guardian, mail("matei"));
    const ctx = await loadAppointmentEmailContext({ practiceId: reception.practiceId, appointmentId: await appointmentFor(id) });
    expect(ctx?.to).toBe(guardian);
    expect(ctx?.forChild).toBe("Matei");
  });

  it("the Fișă saves and edits it, and refuses one that is not an email", async () => {
    const id = await child(mail("prima"));
    const second = mail("a-doua");
    const tel = phone();
    expect(await setGuardian({ patientId: id, guardian: { name: "Ion Ionescu", relation: "tată", phone: tel, email: second } })).toEqual({ ok: true });
    expect((await row(id)).message_email).toBe(second);
    expect(await setGuardian({ patientId: id, guardian: { name: "Ion Ionescu", relation: "tată", phone: tel, email: "nu-e-email" } })).toEqual({
      ok: false,
      error: "Emailul aparținătorului nu este valid.",
    });
  });

  it("clears «Fără email»: the messages have somewhere to go", async () => {
    const r = await createPatient({
      email: "",
      noEmail: true,
      noEmailReason: "părinții nu folosesc email",
      firstName: "Ilinca",
      familyName: "Pop",
      dateOfBirth: "2018-01-01",
      guardian: { name: "Radu Pop", relation: "tată", phone: phone() },
    });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect((await row(r.data.id)).no_email_reason).toBe("părinții nu folosesc email");
    expect(await setGuardian({ patientId: r.data.id, guardian: { name: "Radu Pop", relation: "tată", phone: phone(), email: mail("radu") } })).toEqual({ ok: true });
    expect((await row(r.data.id)).no_email_reason).toBeNull();
  });
});

describe("the Aparținător's portal account (#84)", () => {
  it("sees the child at „Persoane în grijă”", async () => {
    const email = mail("parinte");
    const id = await child(email);
    const ctx = account(email);
    const people = await listPortalFamily(ctx);
    expect(people.map((p) => [p.id, p.relation])).toEqual([[id, "care"]]);
  });

  it("loses the child when the Fișă names another Aparținător, who gets it", async () => {
    const before = mail("vechi");
    const id = await child(before);
    const old = account(before);
    expect((await family(old)).map(([, r]) => r)).toEqual(["care"]);

    const after = mail("nou");
    expect(await setGuardian({ patientId: id, guardian: { name: "Elena Ionescu", relation: "tutore", phone: phone(), email: after } })).toEqual({ ok: true });
    expect(await family(old)).toEqual([]);
    expect((await family(account(after))).map(([, r]) => r)).toEqual(["care"]);
  });

  it("an account on another email never sees the child", async () => {
    await child(mail("altcineva"));
    expect(await family(account(mail("strain")))).toEqual([]);
  });
});
