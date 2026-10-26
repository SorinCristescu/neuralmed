import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { BookingPatient } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #75 (spec #65): the email is one of the Câmpuri minime. Patients the
// cabinet already has without one are in «Lipsește emailul» in Pacienți —
// never filled in by themselves — until Recepția records the email on the
// Fișă, or marks the patient «Fără email» with a reason.

const state: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));

const { listPatients, getPatient, createPatient } = await import("@/features/patients/server/actions");
const { setPatientEmail } = await import("@/features/patients/server/email-actions");
const { bookAppointmentForContext } = await import("@/features/schedule/server/appointments");

let reception: PracticeContext;
let elsewhere: PracticeContext;

async function cabinet(label: string): Promise<PracticeContext> {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_email_${label}_${randomUUID().slice(0, 12)}`, name: `Cabinet ${label}`, specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [m] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepție" })
    .returning({ id: members.id });
  return { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: "receptionist" };
}

/** A patient as an older record or the AI left it: written straight to the table. */
async function patient(
  ctx: PracticeContext,
  name: string,
  contact: { email?: string | null; noEmailReason?: string | null } = {},
): Promise<string> {
  const id = randomUUID();
  await runWithPracticeContext(ctx, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, email, no_email_reason, created_by_practice_id)
      values (${id}, ${name}, ${`+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`},
              ${contact.email ?? null}, ${contact.noEmailReason ?? null}, ${ctx.practiceId})
    `);
    await tx.execute(sql`
      insert into tier2.practice_patient (practice_id, patient_id) values (${ctx.practiceId}, ${id})
    `);
  });
  return id;
}

async function phoneOf(id: string) {
  const [r] = await runWithPracticeContext(reception, async (tx) =>
    (await tx.execute(sql`select full_name, phone from tier2.patients where id = ${id}`)) as unknown as {
      full_name: string;
      phone: string;
    }[],
  );
  return r;
}

async function contact(id: string) {
  const [r] = await runWithPracticeContext(reception, async (tx) =>
    (await tx.execute(sql`
      select email, no_email_reason from tier2.patients where id = ${id}
    `)) as unknown as { email: string | null; no_email_reason: string | null }[],
  );
  return r;
}

beforeAll(async () => {
  reception = await cabinet("a");
  elsewhere = await cabinet("b");
  state.ctx = reception;
});

describe("«Lipsește emailul»", () => {
  it("lists the cabinet's patients with no email and no «Fără email» mark", async () => {
    const missing = await patient(reception, "Aurel Lipsă");
    const blank = await patient(reception, "Bianca Gol", { email: "" });
    await patient(reception, "Corina Are", { email: "corina@example.ro" });
    const marked = await patient(reception, "Dumitru Fără", { noEmailReason: "Nu are email" });
    await patient(elsewhere, "Emil Altundeva");

    const list = await listPatients({ missingEmail: true });
    if (!list.ok) throw new Error(JSON.stringify(list));
    expect(list.data.patients.map((p) => p.id).sort()).toEqual([missing, blank].sort());
    expect(list.data.total).toBe(2);

    // The whole list shows the mark beside the patient.
    const all = await listPatients({});
    if (!all.ok) throw new Error(JSON.stringify(all));
    expect(all.data.patients.find((p) => p.id === marked)).toMatchObject({ noEmailReason: "Nu are email" });
  });

  it("never fills anything in by itself", async () => {
    const id = await patient(reception, "Florin Neatins");
    await listPatients({ missingEmail: true });
    expect(await contact(id)).toEqual({ email: null, no_email_reason: null });
  });
});

describe("the email on the Fișă", () => {
  it("Recepția records the email: the patient leaves the list and the account follows", async () => {
    const id = await patient(reception, "Gabriela Completă");
    expect(await setPatientEmail({ patientId: id, email: " Gabriela@Example.ro " })).toEqual({ ok: true });
    expect(await contact(id)).toEqual({ email: "gabriela@example.ro", no_email_reason: null });

    const list = await listPatients({ missingEmail: true });
    expect(list.ok && list.data.patients.map((p) => p.id)).not.toContain(id);
    const [account] = (await db1.execute(sql`
      select email from tier1.user_accounts where patient_ref = ${id}
    `)) as unknown as { email: string | null }[];
    expect(account?.email).toBe("gabriela@example.ro");
  });

  it("Recepția marks «Fără email» with the reason; the Fișă shows it", async () => {
    const id = await patient(reception, "Horia Bătrân");
    expect(await setPatientEmail({ patientId: id, noEmail: true, noEmailReason: "Vârstnic, nu folosește email" })).toEqual({
      ok: true,
    });
    expect(await contact(id)).toEqual({ email: null, no_email_reason: "Vârstnic, nu folosește email" });
    const fisa = await getPatient({ id });
    expect(fisa.ok && fisa.data.patient.noEmailReason).toBe("Vârstnic, nu folosește email");
  });

  it("«Fără email» without a reason, or an address that is not one, is refused", async () => {
    const id = await patient(reception, "Ioana Refuzată");
    expect(await setPatientEmail({ patientId: id, noEmail: true, noEmailReason: " " })).toEqual({
      ok: false,
      error: "Scrieți de ce pacientul nu are email.",
    });
    expect(await setPatientEmail({ patientId: id, email: "ioana" })).toEqual({ ok: false, error: "Adresă de email invalidă." });
    expect(await contact(id)).toEqual({ email: null, no_email_reason: null });
  });

  it("an email recorded on any path clears «Fără email»", async () => {
    const id = await patient(reception, "Julian Găsit", { noEmailReason: "Nu știa adresa" });
    // As an accepted Propunere de modificare writes it.
    await runWithPracticeContext(reception, (tx) =>
      tx.execute(sql`update tier2.patients set email = 'julian@example.ro' where id = ${id}`),
    );
    expect(await contact(id)).toEqual({ email: "julian@example.ro", no_email_reason: null });
  });

  it("«Fără email» never erases an email recorded meanwhile", async () => {
    const id = await patient(reception, "Kira Între Timp");
    // Another receptionist records it while the Fișă is still open.
    expect(await setPatientEmail({ patientId: id, email: "kira@example.ro" })).toEqual({ ok: true });
    expect(await setPatientEmail({ patientId: id, noEmail: true, noEmailReason: "Nu are email" })).toEqual({
      ok: false,
      error: "Pacientul are deja un email. Reîncărcați pagina.",
    });
    expect(await contact(id)).toEqual({ email: "kira@example.ro", no_email_reason: null });
  });

  it("another cabinet's patient cannot be changed", async () => {
    const theirs = await patient(elsewhere, "Laura Străină");
    expect(await setPatientEmail({ patientId: theirs, email: "laura@example.ro" })).toEqual({
      ok: false,
      error: "Pacientul nu a fost găsit.",
    });
    expect(await setPatientEmail({ patientId: theirs, noEmail: true, noEmailReason: "Nu are email" })).toEqual({
      ok: false,
      error: "Pacientul nu a fost găsit.",
    });
  });
});

describe("a returning patient entered as new at the desk", () => {
  let physicianId = "";
  let visitTypeId = "";
  let day = 1;

  beforeAll(async () => {
    const [doc] = await db1
      .insert(members)
      .values({
        practiceId: reception.practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Email",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    const [vt] = await db1
      .insert(visitTypes)
      .values({ practiceId: reception.practiceId, name: "Consult", specialty: "cardiologie", durationMin: 30 })
      .returning({ id: visitTypes.id });
    physicianId = doc.id;
    visitTypeId = vt.id;
  });

  const book = (patient: BookingPatient) =>
    bookAppointmentForContext(reception, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + day++ * 86_400_000),
      patient,
      channel: "staff",
    });

  /** Booked from the calendar as a new patient, with the name and phone already on record. */
  async function again(id: string, typed: { email?: string; noEmailReason?: string }) {
    const known = await phoneOf(id);
    return book({ name: known.full_name, phone: known.phone, ...typed, whenUnsure: "ask" });
  }

  it("the email typed fills a record without one, and the account follows", async () => {
    const id = await patient(reception, "Mihai Revenit");
    expect(await again(id, { email: "mihai@example.ro" })).toMatchObject({ ok: true, patientId: id });
    expect(await contact(id)).toEqual({ email: "mihai@example.ro", no_email_reason: null });
    const [account] = (await db1.execute(sql`
      select email from tier1.user_accounts where patient_ref = ${id}
    `)) as unknown as { email: string | null }[];
    expect(account?.email).toBe("mihai@example.ro");
  });

  it("«Fără email» typed marks a record with neither an email nor the mark", async () => {
    const id = await patient(reception, "Nelu Revenit");
    expect(await again(id, { noEmailReason: "Nu folosește email" })).toMatchObject({ ok: true, patientId: id });
    expect(await contact(id)).toEqual({ email: null, no_email_reason: "Nu folosește email" });
  });

  it("never overwrites an email or a «Fără email» on record", async () => {
    const emailed = await patient(reception, "Oana Știută", { email: "oana@example.ro" });
    expect(await again(emailed, { email: "alta@example.ro" })).toMatchObject({ ok: true, patientId: emailed });
    expect(await again(emailed, { noEmailReason: "Nu are email" })).toMatchObject({ ok: true, patientId: emailed });
    expect(await contact(emailed)).toEqual({ email: "oana@example.ro", no_email_reason: null });

    const marked = await patient(reception, "Petru Marcat", { noEmailReason: "Vârstnic" });
    expect(await again(marked, { noEmailReason: "Alt motiv" })).toMatchObject({ ok: true, patientId: marked });
    expect(await contact(marked)).toEqual({ email: null, no_email_reason: "Vârstnic" });
  });

  it("the AI finding a patient fills only an empty email, never «Fără email» (ticket #76)", async () => {
    const id = await patient(reception, "Radu Sunat");
    const known = await phoneOf(id);
    // The caller spelled it back and confirmed it at the booking.
    expect(await book({ name: known.full_name, phone: known.phone, email: "radu@example.ro" })).toMatchObject({
      ok: true,
      patientId: id,
    });
    expect(await contact(id)).toEqual({ email: "radu@example.ro", no_email_reason: null });
    expect(await book({ name: known.full_name, phone: known.phone, email: "alta@example.ro" })).toMatchObject({ ok: true });
    expect(await contact(id)).toEqual({ email: "radu@example.ro", no_email_reason: null });

    const unmarked = await patient(reception, "Rodica Sunată");
    const her = await phoneOf(unmarked);
    expect(await book({ name: her.full_name, phone: her.phone, noEmailReason: "Nu are" })).toMatchObject({ ok: true });
    expect(await contact(unmarked)).toEqual({ email: null, no_email_reason: null });
  });

  it("«Pacient nou» in Pacienți only says the patient exists: the record is left as it is", async () => {
    const id = await patient(reception, "Vasile Existent");
    const known = await phoneOf(id);
    const reply = await createPatient({ firstName: "Vasile", familyName: "Existent", phone: known.phone, email: "vasile@example.ro" });
    expect(reply).toMatchObject({ ok: false, error: { code: "EXISTS", patient: { id } } });
    expect(await contact(id)).toEqual({ email: null, no_email_reason: null });
  });

  it("«Da, e aceeași persoană» fills the email only where the record has none", async () => {
    const empty = await patient(reception, "Sorina Aleasă");
    expect(await book({ patientId: empty, email: "sorina@example.ro" })).toMatchObject({ ok: true });
    expect(await contact(empty)).toEqual({ email: "sorina@example.ro", no_email_reason: null });

    const known = await patient(reception, "Toma Ales", { email: "toma@example.ro" });
    expect(await book({ patientId: known, email: "alt@example.ro" })).toMatchObject({ ok: true });
    expect(await contact(known)).toEqual({ email: "toma@example.ro", no_email_reason: null });

    const theirs = await patient(elsewhere, "Ursula Străină");
    expect(await book({ patientId: theirs, email: "ursula@example.ro" })).toMatchObject({ ok: false, error: { code: "GONE" } });
  });
});
