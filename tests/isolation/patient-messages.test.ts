import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  getThreadForContext,
  listInboxForContext,
  markThreadReadForContext,
  replyForContext,
} from "@/features/messages/server/inbox";
import {
  getPortalThread,
  listPortalThreads,
  markPortalThreadRead,
  portalUnreadCount,
  sendPortalMessage,
} from "@/features/messages/server/portal";
import { countNotificationsForContext } from "@/features/notifications/server/count";
import type { PatientEmail } from "@/features/notifications/server/patient-email";
import type { PushSender } from "@/features/notifications/server/push";
import { DEFAULT_PREFS } from "@/features/notifications/types";
import { listPortalFamily } from "@/features/portal/server/practices";
import { savePatientSubscription } from "@/features/portal/server/push";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import type { ClinicalRole } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPatientContext, runWithPracticeContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, pushSubscriptions, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #90: the Mesaje between a Pacient and the Recepție. The cabinet's
// Recepție and Admini read and answer them; its clinical staff reads nothing;
// another cabinet reads nothing. In the portal, every account that sees the
// Pacient reads the thread, with the cabinets that Pacient attends, and no
// one else's account does.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const mail = () => `mesaje.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email?: string): PatientPortalContext => ({ clerkUserId: `user_pm_${randomUUID().slice(0, 12)}`, email });
const endpoint = () => `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;

/** The Postgres error under drizzle's «Failed query» wrapper. */
const pgError = (p: Promise<unknown>) => p.then(() => "no error", (e: { cause?: { message?: string } }) => e.cause?.message ?? String(e));

/** A fake push service: what reached which endpoint. */
function pushService() {
  const got: { endpoint: string; payload: { title: string; body: string; url: string } }[] = [];
  const sender: PushSender = async (sub, body) => {
    got.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
    return { statusCode: 201 };
  };
  return { got, sender };
}

/** A fake e-mail sender: what was sent. */
function mailbox() {
  const sent: PatientEmail[] = [];
  return { sent, email: async (m: PatientEmail) => (sent.push(m), true) };
}

type Cabinet = {
  practiceId: string;
  visitTypeId: string;
  physician: PracticeContext;
  as: (role: ClinicalRole, isAdmin?: boolean) => Promise<PracticeContext>;
};

async function cabinet(name: string): Promise<Cabinet> {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_pmsg_${randomUUID().slice(0, 10)}`, name, specialty: "cardiologie" }).returning({ id: practices.id });
  const as = async (role: ClinicalRole, isAdmin = false): Promise<PracticeContext> => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role, isAdmin, displayName: `${role} ${name}`, specialty: role === "physician" ? "cardiologie" : null })
      .returning({ id: members.id });
    return { practiceId: p.id, memberId: m.id, isAdmin, clinicalRole: role } as PracticeContext;
  };
  const physician = await as("physician");
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: physician.memberId, weekday, startTime: "08:00", endTime: "18:00" });
  }
  const [vt] = await db1.insert(visitTypes).values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30 }).returning({ id: visitTypes.id });
  return { practiceId: p.id, visitTypeId: vt.id, physician, as };
}

let a: Cabinet;
let b: Cabinet;
let reception: PracticeContext;
let owner: PracticeContext; // an Admin with no clinical role
let physician: PracticeContext;
let assistant: PracticeContext;
let doctorAdmin: PracticeContext;
let otherReception: PracticeContext;

function at(daysAhead: number) {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(9, 0, 0, 0);
  return d;
}

let n = 0;
async function patientAt(c: Cabinet, email: string, name: string) {
  const booked = await bookAppointmentForContext(
    c.physician,
    {
      visitTypeId: c.visitTypeId,
      physicianId: c.physician.memberId,
      startsAt: at(5 + n++),
      channel: "staff",
      patient: { name, phone: `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email, dateOfBirth: "1980-01-01" },
    },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  return booked.patientId;
}

beforeAll(async () => {
  a = await cabinet("Mesaje Unu");
  b = await cabinet("Mesaje Doi");
  reception = await a.as("receptionist");
  owner = await a.as("none", true);
  physician = a.physician;
  assistant = await a.as("assistant");
  doctorAdmin = await a.as("physician", true);
  otherReception = await b.as("receptionist");
});

describe("the portal writes, the Recepție reads (#90)", () => {
  it("reaches the cabinet's Recepție and Admini, with a push, and nobody else", async () => {
    const email = mail();
    const holder = account(email);
    const patientId = await patientAt(a, email, "Ana Mesaj");
    await listPortalFamily(holder);

    const devices = { reception: endpoint(), owner: endpoint(), physician: endpoint() };
    await db1.insert(pushSubscriptions).values([
      { memberId: reception.memberId, endpoint: devices.reception, p256dh: "p", auth: "a" },
      { memberId: owner.memberId, endpoint: devices.owner, p256dh: "p", auth: "a" },
      { memberId: physician.memberId, endpoint: devices.physician, p256dh: "p", auth: "a" },
    ]);

    const svc = pushService();
    expect(await sendPortalMessage(holder, { practiceId: a.practiceId, patientId, body: "  Pot veni la 10 în loc de 9?  " }, { push: svc.sender })).toEqual({ ok: true });
    expect(svc.got.map((g) => g.endpoint).sort()).toEqual([devices.reception, devices.owner].sort());
    expect(svc.got[0].payload).toEqual({ title: "NeuralMed", body: "Aveți un mesaj nou de la un pacient.", url: "/mesaje", tag: "patient-message" });

    for (const who of [reception, owner, doctorAdmin]) {
      const inbox = await listInboxForContext(who);
      const t = inbox.find((x) => x.patientId === patientId);
      expect(t).toMatchObject({ patientName: "Ana Mesaj", unread: 1, last: { author: "patient", body: "Pot veni la 10 în loc de 9?" } });
    }
    // The clinical staff and another cabinet: nothing, by the code and by the database.
    for (const who of [physician, assistant, otherReception]) {
      expect(await listInboxForContext(who)).toEqual([]);
      expect(await getThreadForContext(who, patientId)).toBeNull();
      const [row] = await runWithPracticeContext(who, (tx) => tx.execute(sql.raw(`select count(*)::int as n from tier2.patient_messages`)) as unknown as Promise<{ n: number }[]>);
      expect(row.n).toBe(0);
    }
  });

  it("puts the unread threads on the Recepție's bell, not on the clinical staff's", async () => {
    const email = mail();
    const holder = account(email);
    const patientId = await patientAt(a, email, "Bell Mesaj");
    await listPortalFamily(holder);
    const before = await countNotificationsForContext(reception, DEFAULT_PREFS);
    const doctorBefore = await countNotificationsForContext(physician, DEFAULT_PREFS);
    await sendPortalMessage(holder, { practiceId: a.practiceId, patientId, body: "Unu" });
    await sendPortalMessage(holder, { practiceId: a.practiceId, patientId, body: "Doi" });
    // One thread, one item, however many Mesaje are in it.
    expect(await countNotificationsForContext(reception, DEFAULT_PREFS)).toBe(before + 1);
    expect(await countNotificationsForContext(physician, DEFAULT_PREFS)).toBe(doctorBefore);
    // Switched off in the preferences: no thread counted.
    const off = { ...DEFAULT_PREFS, patient_message: { ...DEFAULT_PREFS.patient_message, inApp: false } };
    const waiting = (await listInboxForContext(reception)).filter((t) => t.unread > 0).length;
    expect(await countNotificationsForContext(reception, off)).toBe(before + 1 - waiting);

    await markThreadReadForContext(reception, patientId);
    expect(await countNotificationsForContext(reception, DEFAULT_PREFS)).toBe(before);
  });

  it("refuses a cabinet the Pacient does not attend, an account that does not see them, and an empty text", async () => {
    const email = mail();
    const holder = account(email);
    const patientId = await patientAt(a, email, "Dan Strain");
    await listPortalFamily(holder);
    const stranger = account(mail());

    expect(await sendPortalMessage(holder, { practiceId: b.practiceId, patientId, body: "Bună" })).toEqual({ ok: false, error: "not_found" });
    expect(await sendPortalMessage(stranger, { practiceId: a.practiceId, patientId, body: "Bună" })).toEqual({ ok: false, error: "not_found" });
    expect(await sendPortalMessage(holder, { practiceId: a.practiceId, patientId, body: "   " })).toEqual({ ok: false, error: "invalid" });
    expect(await sendPortalMessage(holder, { practiceId: a.practiceId, patientId, body: "x".repeat(2001) })).toEqual({ ok: false, error: "invalid" });
    expect(await getPortalThread(holder, b.practiceId, patientId)).toBeNull();
    expect(await getPortalThread(stranger, a.practiceId, patientId)).toBeNull();
    expect(await listPortalThreads(stranger)).toEqual([]);

    // The database itself: a forged author or another account's name is refused.
    expect(
      await pgError(
        runWithPatientContext(holder, (tx) =>
          tx.execute(sql.raw(
            `insert into tier2.patient_messages (practice_id, patient_id, author, author_member_id, body) values ('${a.practiceId}', '${patientId}', 'practice', '${reception.memberId}', 'fals')`),
          ),
        ),
      ),
    ).toMatch(/row-level security/);
    expect(
      await pgError(
        runWithPatientContext(holder, (tx) =>
          tx.execute(sql.raw(
            `insert into tier2.patient_messages (practice_id, patient_id, author, author_clerk_user_id, body) values ('${a.practiceId}', '${patientId}', 'patient', 'user_altcineva', 'fals')`),
          ),
        ),
      ),
    ).toMatch(/row-level security/);
  });
});

describe("the Recepție answers (#90)", () => {
  it("every account that sees the Pacient reads the answer; it gets a push, and one e-mail until it reads", async () => {
    const email = mail();
    const holder = account(email);
    const patientId = await patientAt(a, email, "Ioana Raspuns");
    await listPortalFamily(holder);
    const carer = account(mail());
    await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via) values (${carer.clerkUserId}, ${patientId}, 'care', 'staff')`;
    const device = endpoint();
    await savePatientSubscription(holder.clerkUserId, { endpoint: device, p256dh: "p", auth: "a" });

    await sendPortalMessage(carer, { practiceId: a.practiceId, patientId, body: "Avem nevoie de o adeverință." });

    // A physician cannot answer.
    expect(await replyForContext(physician, { patientId, body: "Nu" })).toEqual({ ok: false, error: "forbidden" });

    const box = mailbox();
    const svc = pushService();
    expect(await replyForContext(reception, { patientId, body: "O puteți ridica mâine de la recepție." }, { email: box.email, push: svc.sender })).toEqual({
      ok: true,
      emailed: true,
    });
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]).toMatchObject({ kind: "message_reply", practiceId: a.practiceId, to: email, subject: "Mesaje Unu: Recepția v-a răspuns la mesaj" });
    expect(box.sent[0].text).toContain(`/portal/mesaje/${a.practiceId}/${patientId}`);
    expect(box.sent[0].text).not.toContain("adeverință"); // the answer stays in the portal
    expect(svc.got.map((g) => g.endpoint)).toEqual([device]);
    expect(svc.got[0].payload).toMatchObject({ title: "Mesaj nou", url: `/portal/mesaje/${a.practiceId}/${patientId}` });

    // Answering read the patient's Mesaj.
    expect((await listInboxForContext(reception)).find((t) => t.patientId === patientId)?.unread).toBe(0);

    // A second answer before the patient reads: a push, no second e-mail.
    expect(await replyForContext(reception, { patientId, body: "Vă așteptăm între 9 și 17." }, { email: box.email, push: svc.sender })).toEqual({
      ok: true,
      emailed: false,
    });
    expect(box.sent).toHaveLength(1);

    // Both accounts read the thread; the Recepție is «Recepția», not a name.
    for (const who of [holder, carer]) {
      const thread = await getPortalThread(who, a.practiceId, patientId);
      expect(thread?.messages.map((m) => [m.author, m.authorName])).toEqual([
        ["patient", null],
        ["practice", "Recepția"],
        ["practice", "Recepția"],
      ]);
    }
    expect(await portalUnreadCount(holder)).toBe(2);
    const list = await listPortalThreads(holder);
    expect(list.find((t) => t.patientId === patientId && t.practiceId === a.practiceId)).toMatchObject({ unread: 2, practiceName: "Mesaje Unu" });

    // The cabinet sees who answered.
    const inCabinet = await getThreadForContext(owner, patientId);
    expect(inCabinet?.messages.map((m) => m.authorName)).toEqual([null, "receptionist Mesaje Unu", "receptionist Mesaje Unu"]);

    // Read in the portal: the next answer e-mails again.
    await markPortalThreadRead(carer, a.practiceId, patientId);
    expect(await portalUnreadCount(holder)).toBe(0);
    expect((await replyForContext(owner, { patientId, body: "Gata." }, { email: box.email, push: svc.sender })).ok).toBe(true);
    expect(box.sent).toHaveLength(2);
  });

  it("lets no one edit a Mesaj once sent, from either side", async () => {
    const email = mail();
    const holder = account(email);
    const patientId = await patientAt(a, email, "Fix Text");
    await listPortalFamily(holder);
    await sendPortalMessage(holder, { practiceId: a.practiceId, patientId, body: "Original" });
    await replyForContext(reception, { patientId, body: "Răspuns" }, { email: async () => true });

    expect(await pgError(
      runWithPatientContext(holder, (tx) => tx.execute(sql.raw(`update tier2.patient_messages set body = 'schimbat' where patient_id = '${patientId}'`))),
    )).toMatch(/permission denied/);
    expect(await pgError(
      runWithPracticeContext(reception, (tx) => tx.execute(sql.raw(`update tier2.patient_messages set body = 'schimbat' where patient_id = '${patientId}'`))),
    )).toMatch(/permission denied/);
    expect(await pgError(
      runWithPracticeContext(reception, (tx) => tx.execute(sql.raw(`delete from tier2.patient_messages where patient_id = '${patientId}'`))),
    )).toMatch(/permission denied/);
  });
});
