import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addLabResultForContext, confirmLabResultForContext } from "@/features/lab/server/results";
import type { DocStore } from "@/features/lab/server/documents";
import type { PatientEmail } from "@/features/notifications/server/patient-email";
import type { PushSender } from "@/features/notifications/server/push";
import { listPortalFamily } from "@/features/portal/server/practices";
import { savePatientSubscription } from "@/features/portal/server/push";
import { portalDocumentFile, portalLabsAndDocuments } from "@/features/portal/server/record";
import { announceRecordNews, recordPath } from "@/features/portal/server/record-news";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPatientContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #91: the Fișa in the portal shows the lab results a Medic confirmed
// and the documents the cabinet issued, to every account that sees the
// Pacient and to no one else. A draft stays the Medic's; a lab bulletin or an
// external letter stays the cabinet's. Each new one is announced by e-mail
// and push, without a single clinical word.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const mail = () => `fisa.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email?: string): PatientPortalContext => ({ clerkUserId: `user_pf_${randomUUID().slice(0, 12)}`, email });

/** An in-memory blob store: the path decides the bytes. */
const store: DocStore = {
  upload: async () => {},
  download: async (path) => new TextEncoder().encode(`PDF:${path}`),
  remove: async () => {},
};

async function cabinet(name: string) {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_pfisa_${randomUUID().slice(0, 10)}`, name, specialty: "cardiologie" }).returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: `Dr. ${name}`, specialty: "cardiologie" })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: doc.id, weekday, startTime: "08:00", endTime: "18:00" });
  }
  const [vt] = await db1.insert(visitTypes).values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30 }).returning({ id: visitTypes.id });
  return { ctx: { practiceId: p.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" } as PracticeContext, visitTypeId: vt.id };
}

let a: Awaited<ReturnType<typeof cabinet>>;
let b: Awaited<ReturnType<typeof cabinet>>;
let email = "";
let patientId = "";
let holder: PatientPortalContext;
let carer: PatientPortalContext;
const docs = { issued: randomUUID(), bulletin: randomUUID(), letter: randomUUID(), upload: randomUUID() };

async function document(id: string, kind: string, source: string, reviewed: boolean) {
  await admin`
    insert into tier2.lab_documents (id, practice_id, patient_id, physician_id, kind, source, file_name, content_type, byte_size, storage_path, reviewed_by, reviewed_at)
    values (${id}, ${a.ctx.practiceId}, ${patientId}, ${a.ctx.memberId}, ${kind}, ${source}, ${`${kind}.pdf`}, 'application/pdf', 10,
            ${`${a.ctx.practiceId}/${patientId}/${id}.pdf`}, ${reviewed ? a.ctx.memberId : null}, ${reviewed ? new Date() : null})
  `;
}

beforeAll(async () => {
  a = await cabinet("Fisa Unu");
  b = await cabinet("Fisa Doi");
  email = mail();
  const at = new Date(Date.now() + 5 * 86_400_000);
  at.setUTCHours(9, 0, 0, 0);
  const booked = await bookAppointmentForContext(
    a.ctx,
    {
      visitTypeId: a.visitTypeId,
      physicianId: a.ctx.memberId,
      startsAt: at,
      channel: "staff",
      patient: { name: "Ana Fisa", phone: `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email, dateOfBirth: "1980-01-01" },
    },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  patientId = booked.patientId;
  holder = account(email);
  await listPortalFamily(holder);
  carer = account(mail());
  await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via) values (${carer.clerkUserId}, ${patientId}, 'care', 'staff')`;

  await document(docs.issued, "issued_document", "practice", true);
  await document(docs.bulletin, "lab_report", "practice", true);
  await document(docs.letter, "external_letter", "practice", false);
  await document(docs.upload, "patient_upload", "patient_portal", false);
});

const lab = (testName: string, valueText: string) => ({
  patientId,
  labTestRef: null,
  testName,
  performedByLab: "Synevo",
  collectedAt: "2026-10-01",
  valueText,
  unit: "mg/dL",
  referenceRange: "70 - 100",
  note: null,
});

describe("lab results in the portal (#91)", () => {
  it("shows only what a Medic confirmed, from a cabinet the Pacient attends, to every account that sees them", async () => {
    const confirmed = await addLabResultForContext(a.ctx, lab("Glicemie", "92"));
    const draft = await addLabResultForContext(a.ctx, lab("Colesterol", "210"));
    if (!confirmed.ok || !draft.ok) throw new Error("lab insert");
    expect(await confirmLabResultForContext(a.ctx, { resultId: confirmed.resultId })).toEqual({ ok: true, patientId });
    // A cabinet the Pacient does not attend, confirmed or not: never shown.
    const foreign = await addLabResultForContext(b.ctx, lab("TSH", "2.1"));
    if (!foreign.ok) throw new Error("lab insert");
    await confirmLabResultForContext(b.ctx, { resultId: foreign.resultId });

    for (const who of [holder, carer]) {
      const record = await portalLabsAndDocuments(who, patientId);
      expect(record?.labs).toEqual([
        {
          id: confirmed.resultId,
          testName: "Glicemie",
          valueText: "92",
          unit: "mg/dL",
          referenceRange: "70 - 100",
          lab: "Synevo",
          collectedAt: "2026-10-01",
          practiceName: "Fisa Unu",
        },
      ]);
    }
    // By the database itself, not just the query.
    const [row] = (await runWithPatientContext(holder, (tx) =>
      tx.execute(sql`select count(*)::int as n from tier2.lab_results where patient_id = ${patientId}`),
    )) as unknown as { n: number }[];
    expect(row.n).toBe(1);

    expect(await portalLabsAndDocuments(account(mail()), patientId)).toBeNull();
  });
});

describe("documents in the portal (#91)", () => {
  it("lists what the cabinet issued, and nothing else of the file", async () => {
    const record = await portalLabsAndDocuments(carer, patientId);
    expect(record?.documents.map((d) => [d.id, d.title, d.practiceName])).toEqual([[docs.issued, "issued_document.pdf", "Fisa Unu"]]);

    // 0126 narrowed the portal's reach: no lab bulletin, no external letter;
    // the Pacient's own upload stays theirs.
    const rows = (await runWithPatientContext(holder, (tx) =>
      tx.execute(sql`select id from tier2.lab_documents where patient_id = ${patientId} order by id`),
    )) as unknown as { id: string }[];
    expect(rows.map((r) => r.id).sort()).toEqual([docs.issued, docs.upload].sort());
  });

  it("serves the PDF of an issued document only, only to an account that sees the Pacient", async () => {
    const file = await portalDocumentFile(carer, docs.issued, patientId, store);
    expect(new TextDecoder().decode(file!.bytes)).toBe(`PDF:${a.ctx.practiceId}/${patientId}/${docs.issued}.pdf`);
    expect(await portalDocumentFile(holder, docs.issued, undefined, store)).not.toBeNull();
    expect(await portalDocumentFile(holder, docs.bulletin, undefined, store)).toBeNull();
    expect(await portalDocumentFile(holder, docs.upload, undefined, store)).toBeNull();
    expect(await portalDocumentFile(account(mail()), docs.issued, patientId, store)).toBeNull();
  });
});

describe("the announcement (#91)", () => {
  it("e-mails the Pacient and pushes every device of the accounts that see them, with no clinical word", async () => {
    const device = `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;
    await savePatientSubscription(carer.clerkUserId, { endpoint: device, p256dh: "p", auth: "a" });
    const sent: PatientEmail[] = [];
    const pushed: { endpoint: string; payload: { title: string; body: string; url: string } }[] = [];
    const push: PushSender = async (sub, body) => {
      pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
      return { statusCode: 201 };
    };

    expect(await announceRecordNews({ practiceId: a.ctx.practiceId, patientId, kind: "lab" }, { email: async (m) => (sent.push(m), true), push })).toEqual({
      emailed: true,
      pushed: 1,
    });
    expect(sent[0]).toMatchObject({ kind: "lab_results_new", to: email, subject: "Fisa Unu: rezultate noi de analize în portal" });
    expect(sent[0].text).toContain(recordPath(patientId));
    for (const word of ["Glicemie", "92", "Synevo"]) expect(sent[0].text + sent[0].html).not.toContain(word);
    expect(pushed[0]).toMatchObject({ endpoint: device, payload: { title: "Rezultate noi", url: recordPath(patientId) } });

    await announceRecordNews({ practiceId: a.ctx.practiceId, patientId, kind: "document" }, { email: async (m) => (sent.push(m), true), push });
    expect(sent[1]).toMatchObject({ kind: "document_new", subject: "Fisa Unu: un document nou în portal" });
    expect(sent[1].text).not.toContain("issued_document");
  });
});
