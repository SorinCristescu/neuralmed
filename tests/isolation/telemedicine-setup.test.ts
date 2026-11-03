import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  disableTelemedicineForContext,
  enableTelemedicineForContext,
  getTelemedicineSetupForContext,
  saveTelemedicineTextsForContext,
  setDoctorTeleconsultForContext,
  setIntervalModalityForContext,
} from "@/features/telemedicine/server/setup";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Organizație › Teleconsultații (#251): the admin turns it on alone with the
// declaration (Q-A1), picks the eligible doctors (Q-A6), marks video hours
// (Q-A3) and confirms the texts (Q-A8). Everything stays inside the cabinet.

let admin: PracticeContext;
let other: PracticeContext;
let doctorId = "";
let anesthetistId = "";
let assistantCtx: PracticeContext;
let intervalId = "";

async function practice(name: string) {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_tm_${randomUUID().slice(0, 12)}`, name, specialty: "cardiologie", contactPhone: "0722000000", contactEmail: "contact@cv.ro" })
    .returning({ id: practices.id });
  return p.id;
}

beforeAll(async () => {
  const p = await practice("CardioVita Test");
  const [adm] = await db1
    .insert(members)
    .values({ practiceId: p, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "none", isAdmin: true, displayName: "Ana Admin" })
    .returning({ id: members.id, clerkUserId: members.clerkUserId });
  admin = { practiceId: p, memberId: adm.id, isAdmin: true, clinicalRole: "none", clerkUserId: adm.clerkUserId };
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Ionescu", specialty: "cardiologie" })
    .returning({ id: members.id });
  doctorId = doc.id;
  const [est] = await db1
    .insert(members)
    .values({ practiceId: p, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Pop", specialty: "ati" })
    .returning({ id: members.id });
  anesthetistId = est.id;
  const [asst] = await db1
    .insert(members)
    .values({ practiceId: p, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "assistant", displayName: "Asistenta" })
    .returning({ id: members.id });
  assistantCtx = { practiceId: p, memberId: asst.id, isAdmin: false, clinicalRole: "assistant" };
  const [iv] = await db1
    .insert(memberAvailability)
    .values({ practiceId: p, memberId: doc.id, weekday: 0, startTime: "09:00", endTime: "13:00" })
    .returning({ id: memberAvailability.id });
  intervalId = iv.id;

  const o = await practice("Alt cabinet");
  const [oa] = await db1
    .insert(members)
    .values({ practiceId: o, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "none", isAdmin: true, displayName: "Alt admin" })
    .returning({ id: members.id });
  other = { practiceId: o, memberId: oa.id, isAdmin: true, clinicalRole: "none" };
});

describe("Organizație › Teleconsultații (#251)", () => {
  it("is for admins only", async () => {
    expect(await getTelemedicineSetupForContext(assistantCtx)).toBeNull();
    expect(await enableTelemedicineForContext(assistantCtx, { declared: true })).toMatchObject({ ok: false });
  });

  it("starts switched off, with the doctors and why one of them cannot", async () => {
    const s = await getTelemedicineSetupForContext(admin);
    expect(s?.enabled).toBe(false);
    // «Specialități» is already done: the cabinet has an eligible doctor.
    expect(s?.progress).toEqual({ done: 1, total: 7 });
    const byId = new Map(s!.doctors.map((d) => [d.memberId, d]));
    expect(byId.get(doctorId)).toMatchObject({ eligible: true, reason: null, picked: false });
    expect(byId.get(anesthetistId)).toMatchObject({ eligible: false, reason: "Anestezie și terapie intensivă nu este în lista HG 1133/2022." });
    expect(s!.doctors.find((d) => d.name === "Asistenta")).toBeUndefined();
    expect(s!.defaults.contact).toContain("0722000000");
  });

  it("turning it on needs the declaration, and records who and when", async () => {
    expect(await enableTelemedicineForContext(admin, { declared: false })).toMatchObject({ ok: false });
    expect(await enableTelemedicineForContext(admin, { declared: true })).toEqual({ ok: true });
    const [p] = await db1.select().from(practices).where(eq(practices.id, admin.practiceId));
    expect(p.telemedicineEnabled).toBe(true);
    expect(p.telemedicineEnabledBy).toBe(admin.clerkUserId);
    expect(p.telemedicineEnabledAt).toBeInstanceOf(Date);
    const s = await getTelemedicineSetupForContext(admin);
    expect(s?.enabledByName).toBe("Ana Admin");
  });

  it("picks an eligible doctor, refuses an ineligible one and another cabinet's", async () => {
    expect(await setDoctorTeleconsultForContext(admin, { memberId: doctorId, picked: true })).toEqual({ ok: true });
    expect(await setDoctorTeleconsultForContext(admin, { memberId: anesthetistId, picked: true })).toMatchObject({ ok: false });
    expect(await setDoctorTeleconsultForContext(other, { memberId: doctorId, picked: false })).toMatchObject({ ok: false });
    const [m] = await db1.select().from(members).where(eq(members.id, doctorId));
    expect(m.teleconsultEnabled).toBe(true);
  });

  it("marks an interval Video or Ambele, only inside the cabinet", async () => {
    expect(await setIntervalModalityForContext(other, { availabilityId: intervalId, modality: "video" })).toMatchObject({ ok: false });
    expect(await setIntervalModalityForContext(admin, { availabilityId: intervalId, modality: "both" })).toEqual({ ok: true });
    const s = await getTelemedicineSetupForContext(admin);
    const doc = s!.doctors.find((d) => d.memberId === doctorId)!;
    expect(doc.hours).toEqual([expect.objectContaining({ id: intervalId, weekday: 0, modality: "both" })]);
    expect(s!.steps.find((x) => x.key === "program")?.status).toBe("done");
  });

  it("confirms the texts; both must be filled", async () => {
    expect(await saveTelemedicineTextsForContext(admin, { contact: " ", support: "x" })).toMatchObject({ ok: false });
    expect(await saveTelemedicineTextsForContext(admin, { contact: "0722 000 000", support: "office@neuralmed.io" })).toEqual({ ok: true });
    const s = await getTelemedicineSetupForContext(admin);
    expect(s?.texts).toMatchObject({ contact: "0722 000 000", support: "office@neuralmed.io" });
    expect(s?.texts.confirmedAt).not.toBeNull();
  });

  it("counts a video visit type, then is not yet visible: the test call is still to do", async () => {
    await db1.insert(visitTypes).values({ practiceId: admin.practiceId, name: "Consultație video", specialty: "cardiologie", modality: "video", priceCents: 25000, durationMin: 20 });
    const s = await getTelemedicineSetupForContext(admin);
    expect(s?.steps.find((x) => x.key === "tipuri")?.status).toBe("done");
    // The test call exists since #275: the step is to do, no longer «În curând».
    expect(s?.steps.find((x) => x.key === "apel_test")?.status).toBe("todo");
    expect(s?.visible).toBe(false);
  });

  it("turning it off keeps the configuration", async () => {
    expect(await disableTelemedicineForContext(admin)).toEqual({ ok: true });
    const s = await getTelemedicineSetupForContext(admin);
    expect(s?.enabled).toBe(false);
    expect(s?.doctors.find((d) => d.memberId === doctorId)?.picked).toBe(true);
    expect(s?.texts.contact).toBe("0722 000 000");
  });
});
