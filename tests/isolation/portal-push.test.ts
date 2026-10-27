import { randomUUID } from "node:crypto";

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PushSender } from "@/features/notifications/server/push";
import { listPortalFamily } from "@/features/portal/server/practices";
import {
  deletePatientSubscription,
  getPatientPrefs,
  hasPatientSubscription,
  notifyPatient,
  savePatientPrefs,
  savePatientSubscription,
} from "@/features/portal/server/push";
import { bookAppointmentForContext, cancelAppointmentForContext, rescheduleAppointmentForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import type { PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #89: the Cont de pacient enrols its devices and keeps two
// preferences (push, recall). The cabinet's events reach every device of
// every account that sees the Pacient, unless it turned push off; nobody
// else's device, and nothing about another cabinet's patient.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());

const mail = () => `push.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email?: string): PatientPortalContext => ({ clerkUserId: `user_pp_${randomUUID().slice(0, 12)}`, email });
const device = () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, p256dh: "p", auth: "a" });

/** A fake push service: what reached which endpoint. */
function pushService() {
  const got: { endpoint: string; payload: { title: string; body: string; url: string } }[] = [];
  const sender: PushSender = async (sub, body) => {
    got.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
    return { statusCode: 201 };
  };
  return { got, sender };
}

let ctx: PracticeContext;
let other: PracticeContext;
let visitTypeId = "";

async function cabinet(name: string) {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_ppush_${randomUUID().slice(0, 10)}`, name, specialty: "cardiologie" }).returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: `Dr. ${name}`, specialty: "cardiologie" })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: doc.id, weekday, startTime: "08:00", endTime: "18:00" });
  }
  const [vt] = await db1.insert(visitTypes).values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30 }).returning({ id: visitTypes.id });
  return { ctx: { practiceId: p.id, memberId: doc.id, isAdmin: true, clinicalRole: "physician" } as PracticeContext, visitTypeId: vt.id };
}

beforeAll(async () => {
  const a = await cabinet("Push Unu");
  ctx = a.ctx;
  visitTypeId = a.visitTypeId;
  other = (await cabinet("Push Doi")).ctx;
});

function at(daysAhead: number, hourUtc = 9) {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d;
}

async function book(email: string | undefined, name: string, days: number, push?: PushSender, phone?: string) {
  const booked = await bookAppointmentForContext(
    ctx,
    { visitTypeId, physicianId: ctx.memberId, startsAt: at(days), channel: "staff", patient: { name, phone: phone ?? `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email, dateOfBirth: "1980-01-01" } },
    { email: async () => true, push },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  return booked;
}

describe("the account's devices and preferences (#89)", () => {
  it("enrols a device, moves it to the account that enrols it last, and lets only its owner remove it", async () => {
    const [a, b] = [account(), account()];
    const d = device();
    expect(await savePatientSubscription(a.clerkUserId, d)).toEqual({ ok: true });
    expect(await hasPatientSubscription(a.clerkUserId, d.endpoint)).toBe(true);

    expect(await savePatientSubscription(b.clerkUserId, d)).toEqual({ ok: true });
    expect(await hasPatientSubscription(a.clerkUserId, d.endpoint)).toBe(false);

    await deletePatientSubscription(a.clerkUserId, d.endpoint); // not a's any more
    expect(await hasPatientSubscription(b.clerkUserId, d.endpoint)).toBe(true);
    await deletePatientSubscription(b.clerkUserId, d.endpoint);
    expect(await hasPatientSubscription(b.clerkUserId, d.endpoint)).toBe(false);
  });

  it("refuses an endpoint that is not a browser push service", async () => {
    expect(await savePatientSubscription(account().clerkUserId, { endpoint: "https://evil.example.com/x", p256dh: "p", auth: "a" })).toEqual({ ok: false });
  });

  it("keeps push and recall on until the account turns them off", async () => {
    const a = account();
    expect(await getPatientPrefs(a.clerkUserId)).toEqual({ push: true, recall: true });
    expect(await savePatientPrefs(a.clerkUserId, { recall: false })).toEqual({ push: true, recall: false });
    expect(await getPatientPrefs(a.clerkUserId)).toEqual({ push: true, recall: false });
  });
});

describe("the cabinet's events by push (#89)", () => {
  it("reaches every device of the accounts that see the Pacient, and only theirs", async () => {
    const email = mail();
    const holder = account(email);
    const { patientId } = await book(email, "Ana Push", 5);
    await listPortalFamily(holder); // the account links on its first visit
    const carer = account(mail());
    await admin`insert into tier2.patient_account_link (clerk_user_id, patient_id, relation, linked_via) values (${carer.clerkUserId}, ${patientId}, 'care', 'staff')`;
    const stranger = account(mail());
    const [dh, dc, ds] = [device(), device(), device()];
    await savePatientSubscription(holder.clerkUserId, dh);
    await savePatientSubscription(carer.clerkUserId, dc);
    await savePatientSubscription(stranger.clerkUserId, ds);

    const svc = pushService();
    const payload = { title: "Document nou", body: "Cabinet: aveți un document nou în portal.", url: "/portal" };
    expect(await notifyPatient({ practiceId: ctx.practiceId, patientId, payload }, svc.sender)).toEqual({ sent: 2 });
    expect(svc.got.map((g) => g.endpoint).sort()).toEqual([dh.endpoint, dc.endpoint].sort());

    // Push off for the carer: only the holder's device.
    await savePatientPrefs(carer.clerkUserId, { push: false });
    const again = pushService();
    expect(await notifyPatient({ practiceId: ctx.practiceId, patientId, payload }, again.sender)).toEqual({ sent: 1 });
    expect(again.got.map((g) => g.endpoint)).toEqual([dh.endpoint]);

    // Another cabinet learns nothing about this Pacient's accounts.
    const foreign = pushService();
    expect(await notifyPatient({ practiceId: other.practiceId, patientId, payload }, foreign.sender)).toEqual({ sent: 0 });
  });

  it("prunes a device the push service says is gone", async () => {
    const email = mail();
    const holder = account(email);
    const { patientId } = await book(email, "Dan Gone", 6);
    await listPortalFamily(holder);
    const d = device();
    await savePatientSubscription(holder.clerkUserId, d);
    const gone: PushSender = async () => {
      throw Object.assign(new Error("gone"), { statusCode: 410 });
    };
    await notifyPatient({ practiceId: ctx.practiceId, patientId, payload: { title: "x", body: "y", url: "/portal" } }, gone);
    expect(await hasPatientSubscription(holder.clerkUserId, d.endpoint)).toBe(false);
  });

  it("follows a Programare through the funnel: booked, moved, cancelled — content-minimal, into the portal", async () => {
    const email = mail();
    const holder = account(email);
    const tel = "+40733" + String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
    const first = await book(email, "Mara Funnel", 7, undefined, tel);
    await listPortalFamily(holder);
    await savePatientSubscription(holder.clerkUserId, device());

    const svc = pushService();
    const booked = await book(email, "Mara Funnel", 9, svc.sender, tel);
    expect(booked.patientId).toBe(first.patientId);
    await rescheduleAppointmentForContext(ctx, { appointmentId: booked.appointmentId, startsAt: at(10) }, { email: async () => true, push: svc.sender });
    await cancelAppointmentForContext(ctx, { appointmentId: booked.appointmentId }, { email: async () => true, push: svc.sender });

    expect(svc.got.map((g) => g.payload.title)).toEqual(["Programare nouă", "Programare mutată", "Programare anulată"]);
    for (const g of svc.got) {
      expect(g.payload.url).toBe(`/portal/programari/${booked.appointmentId}`);
      expect(g.payload.body).toContain("Push Unu");
      expect(g.payload.body).not.toContain("Consult"); // never the visit type
    }
  });
});
