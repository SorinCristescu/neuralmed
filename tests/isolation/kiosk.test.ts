import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  assignmentsForSession,
  completeAssignment,
  deviceForToken,
  endSession,
  expireStaleSessions,
  liveSessionForDevice,
  openSession,
  registerDevice,
} from "@/features/kiosk/server/session";
import { openSessionByScan, SCAN_MESSAGES } from "@/features/kiosk/server/scan";
import { mintAccessKey } from "@/features/onboarding/server/access-keys";
import { screenKeyForAppointment } from "@/features/onboarding/server/form-qr";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  formTemplates,
  formTemplateVersions,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// W11 acceptance (spec Phase K gate, :1163): "a session exposes only that
// patient's pending assignments; timeout ends it; no patient data remains on
// the device; staff-assisted completion is recorded and blocked for consent
// forms."
//
// ⚠️ THE CONSENT RULE IS THE ONE TO READ. §6.5: "Assisted completion by staff
// never applies to consent — the patient acts personally, or the consent is
// collected on paper and attached." On the portal this cannot arise; on a
// kiosk it is the obvious shortcut a busy front desk reaches for.

const SCHEMA = {
  title: "Formular",
  locale: "ro",
  fields: [{ key: "camp", label: "Câmp", type: "text", required: false }],
};

let practiceId = "";
let physicianId = "";
let visitTypeId = "";
let ctx: PracticeContext;
let deviceId = "";
let deviceToken = "";

async function adopt(starterKey: string, kind: string, name: string) {
  const [tpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId,
      kind,
      name,
      status: "active",
      currentVersion: 1,
      source: "starter_template",
      sourceStarterKey: starterKey,
      sourceVersion: 1,
    })
    .returning({ id: formTemplates.id });
  await db1.insert(formTemplateVersions).values({
    templateId: tpl.id,
    version: 1,
    schema: SCHEMA,
    publishedAt: new Date(),
  });
  return tpl.id;
}

// Each booking needs its OWN slot: tier1.appointments carries a GiST
// exclusion constraint against double-booking (0015:41-45), so reusing one
// start time makes every booking after the first fail — correctly.
let slotOffset = 0;
async function bookFor(name: string, phone: string) {
  slotOffset += 1;
  const booked = await bookAppointmentForContext(ctx, {
    visitTypeId,
    physicianId,
    startsAt: new Date(Date.now() + 2 * 86_400_000 + slotOffset * 3_600_000),
    patient: { name, phone },
    channel: "staff",
  });
  if (!booked.ok) throw new Error("booking failed");
  const [appt] = await db1
    .select({ patientRef: appointments.patientRef })
    .from(appointments)
    .where(sql`${appointments.id} = ${booked.appointmentId}`);
  return { appointmentId: booked.appointmentId, patientId: appt.patientRef };
}

describe("W11 — kiosk hand-over", () => {
  beforeAll(async () => {
    const [p] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_kiosk_${randomUUID().slice(0, 10)}`,
        name: "Cabinet Kiosk",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    practiceId = p.id;

    const [doc] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Kiosk",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    physicianId = doc.id;
    ctx = { practiceId, memberId: physicianId, isAdmin: true, clinicalRole: "physician" };

    await adopt("consent_gdpr_contact", "consent", "Consimțământ contact");
    await adopt("consent_gdpr_health_data", "consent", "Consimțământ date");
    await adopt("intake_generic", "previsit_intake", "Chestionar");

    const [vt] = await db1
      .insert(visitTypes)
      .values({ practiceId, name: "Consult", specialty: "cardiologie", durationMin: 30 })
      .returning({ id: visitTypes.id });
    visitTypeId = vt.id;

    const registered = await registerDevice(ctx, { label: "Tabletă recepție 1" });
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;
    deviceId = registered.deviceId;
    deviceToken = registered.token;
  });

  // -------------------------------------------------------------------------
  // Devices
  // -------------------------------------------------------------------------

  it("🔴 the device token is stored HASHED", async () => {
    // The credential most likely to be physically stolen — a tablet in a
    // waiting room. A leaked registry must yield the existence of tablets, not
    // access to them.
    const [row] = await db1.execute(sql`
      select device_token_hash from tier1.kiosk_device where id = ${deviceId}
    `) as unknown as { device_token_hash: string }[];
    expect(row.device_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.device_token_hash).not.toBe(deviceToken);

    // And the token still resolves.
    const resolved = await deviceForToken(deviceToken);
    expect(resolved?.id).toBe(deviceId);
    expect(await deviceForToken("wrong-token")).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 🔴 The Phase K gate
  // -------------------------------------------------------------------------

  it("a session exposes ONLY that patient's pending assignments", async () => {
    const a = await bookFor("Ion Kiosk", "+40740222111");
    const b = await bookFor("Maria Kiosk", "+40740222222");

    const opened = await openSession(ctx, {
      deviceId,
      patientId: a.patientId,
      appointmentId: a.appointmentId,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    const exposed = await assignmentsForSession(practiceId, opened.session.sessionId);
    expect(exposed.length).toBeGreaterThan(0);

    // None of them belong to the other patient.
    const otherRows = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.form_assignment where patient_id = ${b.patientId}
      `)) as unknown as { id: string }[],
    );
    const otherIds = new Set(otherRows.map((r) => r.id));
    expect(exposed.every((e) => !otherIds.has(e.id))).toBe(true);
  });

  it("🔴 the allow-list does NOT widen mid-session", async () => {
    // §3.9 stores "exactly which form_assignments are exposed". A live query
    // would widen when the engine re-runs before the visit (§6.4 runs it on a
    // schedule), putting a form on a tablet already in a patient's hands that
    // the staff member never handed over.
    const s = await bookFor("Vlad Kiosk", "+40740222333");
    const opened = await openSession(ctx, {
      deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    if (!opened.ok) return;
    const before = await assignmentsForSession(practiceId, opened.session.sessionId);

    // A new assignment lands after hand-over.
    const [tpl] = await db1
      .select({ id: formTemplates.id })
      .from(formTemplates)
      .where(sql`${formTemplates.practiceId} = ${practiceId} and ${formTemplates.kind} = 'previsit_intake'`);
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        insert into tier2.form_assignment
          (patient_id, practice_id, appointment_ref, form_template_ref,
           form_template_version, reason, status)
        values (${s.patientId}, ${practiceId}, ${s.appointmentId}, ${tpl.id},
                1, 'periodic_update', 'pending')
        on conflict do nothing
      `),
    );

    const after = await assignmentsForSession(practiceId, opened.session.sessionId);
    expect(after.map((a) => a.id).sort()).toEqual(before.map((a) => a.id).sort());
  });

  it("🔴 STAFF-assisted completion is REFUSED on a consent", async () => {
    // §6.5's closing rule, and the shortcut a busy front desk actually reaches
    // for: long queue, patient struggling with the tablet, receptionist taps
    // the box "for" them. That is not consent.
    const s = await bookFor("Ana Kiosk", "+40740222444");
    const opened = await openSession(ctx, {
      deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    if (!opened.ok) return;

    const exposed = await assignmentsForSession(practiceId, opened.session.sessionId);
    const consent = exposed.find((a) => a.isConsent);
    expect(consent, "the fixture must include a consent assignment").toBeDefined();

    const refused = await completeAssignment(practiceId, {
      sessionId: opened.session.sessionId,
      assignmentId: consent!.id,
      completedBy: "staff",
    });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.error.code).toBe("FORBIDDEN");
    // The message routes the practice to the lawful alternative rather than
    // just blocking them.
    expect(refused.error.message).toContain("hârtie");

    // The patient acting personally is fine — consent on a kiosk is still
    // consent (§6.5's closing paragraph).
    const allowed = await completeAssignment(practiceId, {
      sessionId: opened.session.sessionId,
      assignmentId: consent!.id,
      completedBy: "patient",
    });
    expect(allowed.ok).toBe(true);
  });

  it("a minor's consent on the tablet is recorded as the Aparținător's (#40)", async () => {
    const s = await bookFor("Andrei Kiosk", "+40740222601");
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        update tier2.patients
        set date_of_birth = '2016-06-01',
            legal_guardian = ${JSON.stringify({ name: "Elena Kiosk", relation: "mamă", phone: "+40740222601" })}::jsonb
        where id = ${s.patientId}
      `),
    );
    const opened = await openSession(ctx, { deviceId, patientId: s.patientId, appointmentId: s.appointmentId });
    if (!opened.ok) throw new Error("session not opened");
    const consent = (await assignmentsForSession(practiceId, opened.session.sessionId)).find((a) => a.isConsent)!;

    // #46: without the Aparținător's declaration, a minor's consent is refused.
    const undeclared = await completeAssignment(practiceId, {
      sessionId: opened.session.sessionId,
      assignmentId: consent.id,
      completedBy: "patient",
    });
    expect(!undeclared.ok && undeclared.error.code).toBe("VALIDATION");

    // The tablet says "patient"; the server knows it is a minor.
    const done = await completeAssignment(practiceId, {
      sessionId: opened.session.sessionId,
      assignmentId: consent.id,
      completedBy: "patient",
      guardianDeclared: true,
    });
    expect(done.ok).toBe(true);
    const signed = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select signed_by, signer_name, signer_relation from tier2.consents where patient_id = ${s.patientId}
      `)) as unknown as { signed_by: string; signer_name: string; signer_relation: string }[],
    );
    expect(signed).toEqual([{ signed_by: "guardian", signer_name: "Elena Kiosk", signer_relation: "mamă" }]);
    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select completed_by, channel from tier2.form_assignment where id = ${consent.id}
      `)) as unknown as { completed_by: string; channel: string }[],
    );
    expect(row).toEqual({ completed_by: "guardian", channel: "kiosk" });
  });

  it("🔴 completing on the tablet STORES the answers, not just a status", async () => {
    // Before this the kiosk flipped form_assignment.status and stored nothing:
    // a form "completed" at the cabinet left no answers, so a declared allergy
    // filled in the waiting room never reached the prescribing surface.
    const s = await bookFor("Ana Tabletă", "+40740222777");
    const opened = await openSession(ctx, {
      deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    const exposed = await assignmentsForSession(practiceId, opened.session.sessionId);
    const consent = exposed.find((a) => a.isConsent);
    expect(consent).toBeDefined();

    const done = await completeAssignment(practiceId, {
      sessionId: opened.session.sessionId,
      assignmentId: consent!.id,
      completedBy: "patient",
      values: { camp: "da" }, // matches this suite's SCHEMA fixture
    });
    expect(done.ok, JSON.stringify(done)).toBe(true);

    const answers = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select responses from tier2.intake_responses
        where assignment_ref = ${consent!.id}
      `)) as unknown as { responses: Record<string, unknown> }[],
    );
    expect(answers).toHaveLength(1);

    // And a consent assignment produces the CONSENT RECORD — method
    // 'in_office', because the patient signed on a cabinet device at the desk.
    const consents = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select kind, method, collected_by from tier2.consents
        where patient_id = ${s.patientId}
      `)) as unknown as {
        kind: string;
        method: string;
        collected_by: string | null;
      }[],
    );
    expect(consents).toHaveLength(1);
    expect(consents[0].method).toBe("in_office");
    // collected_by stays NULL: nobody TOOK this consent, the patient gave it.
    // The session's opened_by already records who was accountable for handing
    // the tablet over.
    expect(consents[0].collected_by).toBeNull();
  });

  it("🔴 the DATABASE refuses it too, not just the application", async () => {
    // Two layers, because this is the rule most likely to be routed around by
    // a future code path that does not go through completeAssignment.
    const s = await bookFor("Radu Kiosk", "+40740222555");
    const rows = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.form_assignment
        where patient_id = ${s.patientId} and is_consent
        limit 1
      `)) as unknown as { id: string }[],
    );
    expect(rows.length).toBeGreaterThan(0);

    let error = "";
    try {
      await runWithPracticeContext(ctx, (tx) =>
        tx.execute(sql`
          update tier2.form_assignment
          set status = 'completed', completed_at = now(),
              completed_by = 'staff', channel = 'staff_assisted'
          where id = ${rows[0].id}
        `),
      );
    } catch (err) {
      let cur: unknown = err;
      while (cur instanceof Error) {
        error += ` ${cur.message}`;
        cur = cur.cause;
      }
    }
    expect(error).toMatch(/consent_never_staff_assisted/i);
  });

  it("staff-assisted completion of a NON-consent form is recorded, not hidden", async () => {
    // §6.5 step 5: assisted completion "must be recorded, not hidden". The
    // channel distinguishes it permanently.
    const s = await bookFor("Dan Kiosk", "+40740222666");
    const opened = await openSession(ctx, {
      deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    if (!opened.ok) return;

    const exposed = await assignmentsForSession(practiceId, opened.session.sessionId);
    const intake = exposed.find((a) => !a.isConsent);
    expect(intake).toBeDefined();

    expect(
      (await completeAssignment(practiceId, {
        sessionId: opened.session.sessionId,
        assignmentId: intake!.id,
        completedBy: "staff",
      })).ok,
    ).toBe(true);

    const [row] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select completed_by, channel from tier2.form_assignment where id = ${intake!.id}
      `)) as unknown as { completed_by: string; channel: string }[],
    );
    expect(row.completed_by).toBe("staff");
    expect(row.channel).toBe("staff_assisted");
  });

  // -------------------------------------------------------------------------
  // Timeout and hand-over hygiene
  // -------------------------------------------------------------------------

  it("🔴 an expired session is dead to every reader, sweeper or no sweeper", async () => {
    // The hard timeout must not be only as reliable as a cron. Every reader
    // re-derives liveness from expires_at.
    const s = await bookFor("Elena Kiosk", "+40740222777");
    const opened = await openSession(ctx, {
      deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    if (!opened.ok) return;

    // BOTH timestamps move back: 0071's kiosk_session_expires_after_start
    // refuses an expiry before the start, so shoving only expires_at into the
    // past is not a state the table can hold — which is the constraint doing
    // its job. A session that started two hours ago and expired one hour ago
    // is the faithful simulation.
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        update tier2.kiosk_session
        set started_at = now() - interval '2 hours',
            expires_at = now() - interval '1 hour'
        where id = ${opened.session.sessionId}
      `),
    );

    // ended_at is still NULL — nothing has swept it.
    expect(await liveSessionForDevice(deviceId, practiceId)).toBeNull();
    expect(await assignmentsForSession(practiceId, opened.session.sessionId)).toEqual([]);
    // And a completion attempt through it is refused.
    const refused = await completeAssignment(practiceId, {
      sessionId: opened.session.sessionId,
      assignmentId: randomUUID(),
      completedBy: "patient",
    });
    expect(refused.ok).toBe(false);

    // The sweeper is tidiness, not enforcement.
    expect(await expireStaleSessions(practiceId)).toBeGreaterThan(0);
  });

  it("🔴 only ONE live session per device — the previous patient is closed out", async () => {
    // §6.5 step 4: the device returns to a neutral screen between patients.
    // Two live sessions would leave the previous patient's forms reachable.
    const a = await bookFor("Prima Kiosk", "+40740222888");
    const b = await bookFor("Doua Kiosk", "+40740222999");

    const first = await openSession(ctx, {
      deviceId,
      patientId: a.patientId,
      appointmentId: a.appointmentId,
    });
    if (!first.ok) return;
    const second = await openSession(ctx, {
      deviceId,
      patientId: b.patientId,
      appointmentId: b.appointmentId,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    const live = await liveSessionForDevice(deviceId, practiceId);
    expect(live?.sessionId).toBe(second.session.sessionId);
    expect(live?.patientId).toBe(b.patientId);

    // The first is closed, and shows nothing.
    expect(await assignmentsForSession(practiceId, first.session.sessionId)).toEqual([]);
    const [closed] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select end_reason from tier2.kiosk_session where id = ${first.session.sessionId}
      `)) as unknown as { end_reason: string }[],
    );
    expect(closed.end_reason).toBe("staff_closed");
  });

  it("ending a session leaves the device with nothing to show", async () => {
    const live = await liveSessionForDevice(deviceId, practiceId);
    if (live) {
      await endSession(practiceId, { sessionId: live.sessionId, reason: "completed" });
    }
    expect(await liveSessionForDevice(deviceId, practiceId)).toBeNull();
  });

  it("a patient with nothing outstanding cannot be handed the device", async () => {
    // Handing over a tablet that would show an empty list is a hand-over with
    // no purpose — and an open session with no assignments is a live patient
    // context on a device for no reason.
    const s = await bookFor("Gol Kiosk", "+40740223000");
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        update tier2.form_assignment
        set status = 'completed', completed_at = now(),
            completed_by = 'patient', channel = 'kiosk'
        where patient_id = ${s.patientId}
      `),
    );
    const opened = await openSession(ctx, {
      deviceId,
      patientId: s.patientId,
      appointmentId: s.appointmentId,
    });
    expect(opened.ok).toBe(false);
  });

  // -------------------------------------------------------------------------
  // «Scanează codul» (0102, plan Pas 6)
  // -------------------------------------------------------------------------

  async function sessionRow() {
    const rows = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select patient_id, opened_by, access_key_ref from tier2.kiosk_session
        where device_ref = ${deviceId} and ended_at is null
      `)) as unknown as { patient_id: string; opened_by: string | null; access_key_ref: string | null }[],
    );
    return rows[0];
  }

  it("the front desk's code opens that patient's forms on the tablet, once", async () => {
    const { appointmentId, patientId } = await bookFor("Gelu Scan", "+40740555001");
    const shown = await screenKeyForAppointment(ctx, appointmentId);
    expect(shown.ok).toBe(true);
    if (!shown.ok) return;

    const scanned = await openSessionByScan({ deviceId, practiceId }, shown.url);
    expect(scanned).toEqual({ ok: true });
    // Attributable: the staff member who showed the code, and the code itself.
    expect(await sessionRow()).toMatchObject({ patient_id: patientId, opened_by: physicianId });
    expect((await sessionRow()).access_key_ref).toBeTruthy();

    const again = await openSessionByScan({ deviceId, practiceId }, shown.url);
    expect(again.ok === false && again.error.message).toBe(SCAN_MESSAGES.used);
  });

  it("🔴 another cabinet's tablet learns nothing, and the code stays usable here", async () => {
    const { appointmentId } = await bookFor("Lucia Strain", "+40740555002");
    const shown = await screenKeyForAppointment(ctx, appointmentId);
    if (!shown.ok) throw new Error(shown.reason);

    const foreign = await openSessionByScan({ deviceId: randomUUID(), practiceId: randomUUID() }, shown.url);
    expect(foreign.ok === false && foreign.error.message).toBe(SCAN_MESSAGES.unknown);
    expect(await openSessionByScan({ deviceId, practiceId }, shown.url)).toEqual({ ok: true });
  });

  it("the QR in the patient's e-mail opens the session with no staff hand-over", async () => {
    const { appointmentId, patientId } = await bookFor("Nicu Email", "+40740555003");
    const [inv] = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patient_invitation where appointment_ref = ${appointmentId} limit 1
      `)) as unknown as { id: string }[],
    );
    const key = await mintAccessKey({ practiceId, invitationId: inv.id, purpose: "message" });
    expect(await openSessionByScan({ deviceId, practiceId }, `https://app.test/f/${key!.key}`)).toEqual({ ok: true });
    expect(await sessionRow()).toMatchObject({ patient_id: patientId, opened_by: null });
    expect((await sessionRow()).access_key_ref).toBe(key!.id);
  });

  it("a patient who chose «la cabinet» still gets a code, on an invitation with no address", async () => {
    const { appointmentId } = await bookFor("Olga Cabinet", "+40740555004");
    await runWithPracticeContext(ctx, (tx) =>
      tx.execute(sql`
        update tier2.patient_invitation set status = 'revoked' where appointment_ref = ${appointmentId}
      `),
    );
    const shown = await screenKeyForAppointment(ctx, appointmentId);
    expect(shown.ok).toBe(true);
    const live = await runWithPracticeContext(ctx, async (tx) =>
      (await tx.execute(sql`
        select phone, email from tier2.patient_invitation
        where appointment_ref = ${appointmentId} and status = 'sent'
      `)) as unknown as { phone: string | null; email: string | null }[],
    );
    // Nothing for the sender to deliver: it exists only for the code.
    expect(live).toEqual([{ phone: null, email: null }]);
  });

  it("garbage is «Cod necunoscut»", async () => {
    for (const text of ["", "hello", "https://example.com/f/abc", `${practiceId}.short`]) {
      const r = await openSessionByScan({ deviceId, practiceId }, text);
      expect(r.ok === false && r.error.message).toBe(SCAN_MESSAGES.unknown);
    }
  });

  it("another practice cannot see the sessions", async () => {
    const [other] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_kiosk2_${randomUUID().slice(0, 10)}`,
        name: "Alt cabinet",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });

    const rows = await runWithPracticeContext(
      { ...ctx, practiceId: other.id },
      async (tx) =>
        (await tx.execute(sql`
          select id from tier2.kiosk_session where practice_id = ${practiceId}
        `)) as unknown as { id: string }[],
    );
    expect(rows).toHaveLength(0);
  });
});
