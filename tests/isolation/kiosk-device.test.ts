import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  assignmentsForSession,
  completeAssignment,
  deviceForToken,
  listDevices,
  liveSessionForDevice,
  openSession,
  registerDevice,
  revokeDevice,
  touchSession,
} from "@/features/kiosk/server/session";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  kioskDevice,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// W11 UI (plan phase E). The device registry and the three traps the plan
// named — the ones a browser test could not reach and a code review would
// most easily wave through.

const SCHEMA = {
  title: "Formular",
  locale: "ro",
  fields: [{ key: "camp", label: "Câmp", type: "text", required: false }],
};

let practiceA = "";
let practiceB = "";
let docA = "";
let docB = "";
let visitTypeA = "";
let visitTypeB = "";
let ctxA: PracticeContext;
let ctxB: PracticeContext;

async function seedPractice(name: string) {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_kd_${randomUUID().slice(0, 10)}`,
      name,
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: `Dr. ${name}`,
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  for (const [key, kind, label] of [
    ["consent_gdpr_contact", "consent", "Consimțământ contact"],
    ["intake_generic", "previsit_intake", "Chestionar"],
  ] as const) {
    const [tpl] = await db1
      .insert(formTemplates)
      .values({
        practiceId: p.id,
        kind,
        name: label,
        status: "active",
        currentVersion: 1,
        source: "starter_template",
        sourceStarterKey: key,
        sourceVersion: 1,
      })
      .returning({ id: formTemplates.id });
    await db1.insert(formTemplateVersions).values({
      templateId: tpl.id,
      version: 1,
      schema: SCHEMA,
      publishedAt: new Date(),
    });
  }
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  return { practiceId: p.id, memberId: doc.id, visitTypeId: vt.id };
}

let slot = 0;
async function bookFor(ctx: PracticeContext, visitTypeId: string, name: string) {
  slot += 1;
  const booked = await bookAppointmentForContext(ctx, {
    visitTypeId,
    physicianId: ctx.memberId,
    startsAt: new Date(Date.now() + 5 * 86_400_000 + slot * 3_600_000),
    patient: { name, phone: `+4074055${String(1000 + slot).slice(-4)}` },
    channel: "staff",
  });
  if (!booked.ok) throw new Error("booking failed");
  const [appt] = await db1
    .select({ patientRef: appointments.patientRef })
    .from(appointments)
    .where(eq(appointments.id, booked.appointmentId));
  return { appointmentId: booked.appointmentId, patientId: appt.patientRef };
}

describe("W11 UI — kiosk device registry and the three traps", () => {
  beforeAll(async () => {
    const a = await seedPractice("Kiosk A");
    const b = await seedPractice("Kiosk B");
    practiceA = a.practiceId;
    practiceB = b.practiceId;
    docA = a.memberId;
    docB = b.memberId;
    visitTypeA = a.visitTypeId;
    visitTypeB = b.visitTypeId;
    ctxA = { practiceId: practiceA, memberId: docA, isAdmin: true, clinicalRole: "physician" };
    ctxB = { practiceId: practiceB, memberId: docB, isAdmin: true, clinicalRole: "physician" };
  });

  // -------------------------------------------------------------------------
  // The registry that did not exist
  // -------------------------------------------------------------------------

  it("lists devices with last-seen and in-use state", async () => {
    const created = await registerDevice(ctxA, { label: "Tabletă recepție 1" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    let devices = await listDevices(ctxA);
    expect(devices).toHaveLength(1);
    expect(devices[0].active).toBe(true);
    expect(devices[0].inUse).toBe(false);
    // Never seen until the tablet calls home.
    expect(devices[0].lastSeenAt).toBeNull();

    await deviceForToken(created.token);
    devices = await listDevices(ctxA);
    // ⚠️ The operational half of the stolen-tablet story: a device that stops
    // calling home is the first sign one has left the building.
    expect(devices[0].lastSeenAt).not.toBeNull();
  });

  it("another practice sees none of them", async () => {
    expect(await listDevices(ctxB)).toEqual([]);
  });

  it("🔴 revoking kills the token AND closes the live session", async () => {
    // Two acts. Deactivating alone would leave a stolen tablet showing a
    // patient's forms until its hard timeout — another 25 minutes.
    const created = await registerDevice(ctxA, { label: "Tabletă furată" });
    if (!created.ok) return;
    const s = await bookFor(ctxA, visitTypeA, "Ion Kiosk");
    const opened = await openSession(ctxA, {
      deviceId: created.deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    expect(opened.ok).toBe(true);
    expect(await liveSessionForDevice(created.deviceId, practiceA)).not.toBeNull();

    const revoked = await revokeDevice(ctxA, created.deviceId);
    expect(revoked.ok).toBe(true);

    // The cookie no longer resolves…
    expect(await deviceForToken(created.token)).toBeNull();
    // …and the session it was serving is over.
    expect(await liveSessionForDevice(created.deviceId, practiceA)).toBeNull();
  });

  it("another practice cannot revoke this practice's device", async () => {
    const created = await registerDevice(ctxA, { label: "Tabletă protejată" });
    if (!created.ok) return;
    expect((await revokeDevice(ctxB, created.deviceId)).ok).toBe(false);
    expect(await deviceForToken(created.token)).not.toBeNull();
  });

  // -------------------------------------------------------------------------
  // 🔴 The three traps
  // -------------------------------------------------------------------------

  it("🔴 TRAP 1 — a cross-practice assignmentId is refused", async () => {
    // The action layer only ever passes an assignmentId; practiceId and
    // sessionId come from the device cookie. This proves the layer BELOW it
    // also refuses, so a bug in the action could not open the hole.
    const a = await bookFor(ctxA, visitTypeA, "Ana Kiosk");
    const b = await bookFor(ctxB, visitTypeB, "Bogdan Kiosk");

    const deviceA = await registerDevice(ctxA, { label: "Tabletă A" });
    if (!deviceA.ok) return;
    const opened = await openSession(ctxA, {
      deviceId: deviceA.deviceId,
      patientId: a.patientId,
      appointmentId: a.appointmentId,
    });
    if (!opened.ok) return;

    // Practice B's assignment id, presented to practice A's live session.
    const [foreign] = await runWithPracticeContext(ctxB, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.form_assignment
        where appointment_ref = ${b.appointmentId} limit 1
      `)) as unknown as { id: string }[],
    );
    expect(foreign).toBeDefined();

    const refused = await completeAssignment(practiceA, {
      sessionId: opened.session.sessionId,
      assignmentId: foreign.id,
      completedBy: "patient",
    });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.error.code).toBe("EXPIRED");
  });

  it("🔴 TRAP 2 — touchSession does NOT extend the hard timeout", async () => {
    // The heartbeat refreshes the INACTIVITY clock only. If it moved
    // expires_at, a patient who kept typing would never hit the hard timeout
    // and a tablet could stay live indefinitely.
    const s = await bookFor(ctxA, visitTypeA, "Vlad Kiosk");
    const device = await registerDevice(ctxA, { label: "Tabletă timeout" });
    if (!device.ok) return;
    const opened = await openSession(ctxA, {
      deviceId: device.deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    if (!opened.ok) return;

    const before = await runWithPracticeContext(ctxA, async (tx) =>
      (await tx.execute(sql`
        select expires_at, last_activity_at from tier2.kiosk_session
        where id = ${opened.session.sessionId}
      `)) as unknown as { expires_at: string; last_activity_at: string }[],
    );

    await touchSession(practiceA, opened.session.sessionId);

    const after = await runWithPracticeContext(ctxA, async (tx) =>
      (await tx.execute(sql`
        select expires_at, last_activity_at from tier2.kiosk_session
        where id = ${opened.session.sessionId}
      `)) as unknown as { expires_at: string; last_activity_at: string }[],
    );

    // The inactivity clock moved…
    expect(new Date(after[0].last_activity_at).getTime()).toBeGreaterThanOrEqual(
      new Date(before[0].last_activity_at).getTime(),
    );
    // …and the hard deadline did not.
    expect(new Date(after[0].expires_at).getTime()).toBe(
      new Date(before[0].expires_at).getTime(),
    );
  });

  it("🔴 TRAP 3 — a revoked device's session shows nothing, even mid-form", async () => {
    // The stolen-tablet case end to end: staff revoke while the patient still
    // has the device open. The next read must return an empty allow-list, not
    // the forms already on screen.
    const s = await bookFor(ctxA, visitTypeA, "Elena Kiosk");
    const device = await registerDevice(ctxA, { label: "Tabletă revocată" });
    if (!device.ok) return;
    const opened = await openSession(ctxA, {
      deviceId: device.deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    if (!opened.ok) return;
    expect(
      (await assignmentsForSession(practiceA, opened.session.sessionId)).length,
    ).toBeGreaterThan(0);

    await revokeDevice(ctxA, device.deviceId);

    expect(await assignmentsForSession(practiceA, opened.session.sessionId)).toEqual([]);
    expect(await liveSessionForDevice(device.deviceId, practiceA)).toBeNull();
  });

  it("a device token is stored hashed and never returned again", async () => {
    const created = await registerDevice(ctxA, { label: "Tabletă hash" });
    if (!created.ok) return;
    const [row] = await db1
      .select({ hash: kioskDevice.deviceTokenHash })
      .from(kioskDevice)
      .where(eq(kioskDevice.id, created.deviceId));
    expect(row.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.hash).not.toBe(created.token);
    // listDevices is the only read path, and it does not carry the hash.
    const listed = await listDevices(ctxA);
    expect(Object.keys(listed[0])).not.toContain("deviceTokenHash");
  });
});
