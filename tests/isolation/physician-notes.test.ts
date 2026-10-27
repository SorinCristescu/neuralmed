import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PatientEmail } from "@/features/notifications/server/patient-email";
import { listPhysicianNotesForContext, sendPhysicianNoteForContext } from "@/features/physician-notes/server/notes";
import { listPortalFamily } from "@/features/portal/server/practices";
import { portalLabsAndDocuments } from "@/features/portal/server/record";
import { announceRecordNews, type RecordNews } from "@/features/portal/server/record-news";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import type { ClinicalRole } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPatientContext, runWithPracticeContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #92: a Notă de la medic. Only a Medic sends one, as themselves, to a
// Pacient the cabinet sees, and only while the patient portal exists. Every
// account that sees the Pacient reads it in the Fișa; the Recepție, another
// Medic's list and another cabinet do not. Sent once, never edited; the
// announcement carries not a word of it.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const mail = () => `nota.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email?: string): PatientPortalContext => ({ clerkUserId: `user_pn_${randomUUID().slice(0, 12)}`, email });
const pgError = (p: Promise<unknown>) => p.then(() => "no error", (e: { cause?: { message?: string } }) => e.cause?.message ?? String(e));

async function cabinet(name: string) {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_pnote_${randomUUID().slice(0, 10)}`, name, specialty: "cardiologie" }).returning({ id: practices.id });
  const as = async (role: ClinicalRole, displayName = `${role} ${name}`): Promise<PracticeContext> => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role, displayName, specialty: role === "physician" ? "cardiologie" : null })
      .returning({ id: members.id });
    return { practiceId: p.id, memberId: m.id, isAdmin: false, clinicalRole: role } as PracticeContext;
  };
  const doctor = await as("physician", `Dr. ${name}`);
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: doctor.memberId, weekday, startTime: "08:00", endTime: "18:00" });
  }
  const [vt] = await db1.insert(visitTypes).values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30 }).returning({ id: visitTypes.id });
  return { doctor, as, visitTypeId: vt.id };
}

let a: Awaited<ReturnType<typeof cabinet>>;
let foreignDoctor: PracticeContext;
let email = "";
let patientId = "";
let holder: PatientPortalContext;
let carer: PatientPortalContext;
const announced: RecordNews[] = [];
const on = { enabled: true, announce: async (n: RecordNews) => void announced.push(n) };
const TEXT = "Rezultatele sunt bune. Continuați tratamentul încă o lună, apoi reveniți la control.";

beforeAll(async () => {
  a = await cabinet("Nota Unu");
  foreignDoctor = (await cabinet("Nota Doi")).doctor;
  email = mail();
  const at = new Date(Date.now() + 5 * 86_400_000);
  at.setUTCHours(9, 0, 0, 0);
  const booked = await bookAppointmentForContext(
    a.doctor,
    {
      visitTypeId: a.visitTypeId,
      physicianId: a.doctor.memberId,
      startsAt: at,
      channel: "staff",
      patient: { name: "Ion Nota", phone: `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email, dateOfBirth: "1970-01-01" },
    },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  patientId = booked.patientId;
  holder = account(email);
  await listPortalFamily(holder);
  carer = account(mail());
  await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via) values (${carer.clerkUserId}, ${patientId}, 'care', 'staff')`;
});

describe("sending a Notă de la medic (#92)", () => {
  it("only a Medic, only to a Pacient the cabinet sees, only with the portal on; then it is announced", async () => {
    const reception = await a.as("receptionist");
    expect(await sendPhysicianNoteForContext(reception, { patientId, body: TEXT, source: "record" }, on)).toEqual({ ok: false, error: "forbidden" });
    expect(await sendPhysicianNoteForContext(a.doctor, { patientId, body: TEXT, source: "record" }, { ...on, enabled: false })).toEqual({ ok: false, error: "off" });
    expect(await sendPhysicianNoteForContext(a.doctor, { patientId, body: "   ", source: "record" }, on)).toEqual({ ok: false, error: "invalid" });
    expect(await sendPhysicianNoteForContext(foreignDoctor, { patientId, body: TEXT, source: "record" }, on)).toEqual({ ok: false, error: "not_found" });
    expect(announced).toEqual([]);

    const sent = await sendPhysicianNoteForContext(a.doctor, { patientId, body: `  ${TEXT}  `, source: "assistant" }, on);
    expect(sent.ok).toBe(true);
    expect(announced).toEqual([{ practiceId: a.doctor.practiceId, patientId, kind: "note" }]);

    const mine = await listPhysicianNotesForContext(a.doctor, patientId);
    expect(mine.map((n) => [n.body, n.source])).toEqual([[TEXT, "assistant"]]);
  });

  it("is read in the portal by every account that sees the Pacient, and by no one else in the cabinet", async () => {
    for (const who of [holder, carer]) {
      const record = await portalLabsAndDocuments(who, patientId);
      expect(record?.notes.map((n) => [n.body, n.physicianName, n.practiceName])).toEqual([[TEXT, "Dr. Nota Unu", "Nota Unu"]]);
    }
    expect(await portalLabsAndDocuments(account(mail()), patientId)).toBeNull();

    // Another Medic of the cabinet, the Recepție, an assistant: not their note.
    const other = await a.as("physician", "Dr. Alt");
    expect(await listPhysicianNotesForContext(other, patientId)).toEqual([]);
    for (const who of [await a.as("receptionist"), await a.as("assistant")]) {
      const [row] = (await runWithPracticeContext(who, (tx) =>
        tx.execute(sql`select count(*)::int as n from tier2.physician_notes where patient_id = ${patientId}`),
      )) as unknown as { n: number }[];
      expect(row.n).toBe(0);
    }
  });

  it("cannot be edited, deleted or forged by the portal once sent", async () => {
    expect(await pgError(runWithPracticeContext(a.doctor, (tx) => tx.execute(sql`update tier2.physician_notes set body = 'alt text' where patient_id = ${patientId}`)))).toMatch(
      /permission denied/,
    );
    expect(await pgError(runWithPracticeContext(a.doctor, (tx) => tx.execute(sql`delete from tier2.physician_notes where patient_id = ${patientId}`)))).toMatch(
      /permission denied/,
    );
    expect(
      await pgError(
        runWithPatientContext(holder, (tx) =>
          tx.execute(sql`
            insert into tier2.physician_notes (practice_id, patient_id, physician_id, body, source)
            values (${a.doctor.practiceId}, ${patientId}, ${a.doctor.memberId}, 'fals', 'record')
          `),
        ),
      ),
    ).toMatch(/row-level security/);
  });

  it("is announced by e-mail and push without a word of it", async () => {
    const sent: PatientEmail[] = [];
    await announceRecordNews({ practiceId: a.doctor.practiceId, patientId, kind: "note" }, { email: async (m) => (sent.push(m), true) });
    expect(sent[0]).toMatchObject({ kind: "physician_note", to: email, subject: "Nota Unu: o notă nouă de la medic" });
    for (const word of ["Rezultatele", "tratamentul", "control"]) expect(sent[0].text + sent[0].html).not.toContain(word);
  });
});
