import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { PatientEmail } from "@/features/notifications/server/patient-email";
import { sendInvitation } from "@/features/onboarding/server/dispatch";

import { portalFormsDue, portalFormsForAppointment, submitPortalForm } from "@/features/portal/server/forms";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPatientContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #88: the forms a Programare owes are filled in the patient portal,
// for the holder and for a Persoană în grijă, in the account's own RLS
// context (0123). The same record as from the e-mail link: the answers, the
// completion (channel «portal»), the consent (method «portal»). Another
// account reaches nothing, through the code or straight at the database.

const admin = postgres(process.env.DATABASE_URL_ADMIN!, { prepare: false, max: 1, onnotice: () => {} });
afterAll(() => admin.end());
afterEach(() => vi.unstubAllEnvs());

const SCHEMA = { title: "Consimțământ", locale: "ro", fields: [{ key: "acord", label: "Sunt de acord", type: "checkbox", required: true, legalCore: true }] };
const mail = () => `formulare.${randomUUID().slice(0, 8)}@exemplu.ro`;
const account = (email: string): PatientPortalContext => ({ clerkUserId: `user_pf_${randomUUID().slice(0, 12)}`, email });

let ctx: PracticeContext;
let physicianId = "";
let visitTypeId = "";

async function adopt(practiceId: string, starterKey: string, kind: string, name: string) {
  const [tpl] = await db1
    .insert(formTemplates)
    .values({ practiceId, kind, name, status: "active", currentVersion: 1, source: "starter_template", sourceStarterKey: starterKey, sourceVersion: 1, lockedFieldKeys: ["acord"] })
    .returning({ id: formTemplates.id });
  await db1.insert(formTemplateVersions).values({ templateId: tpl.id, version: 1, schema: { ...SCHEMA, title: name }, publishedAt: new Date() });
}

beforeAll(async () => {
  const [p] = await db1.insert(practices).values({ clerkOrgId: `org_pf_${randomUUID().slice(0, 10)}`, name: "Cabinet Formulare", specialty: "cardiologie" }).returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Formular", specialty: "cardiologie" })
    .returning({ id: members.id });
  physicianId = doc.id;
  ctx = { practiceId: p.id, memberId: doc.id, isAdmin: true, clinicalRole: "physician" };
  await adopt(p.id, "consent_gdpr_contact", "consent", "Consimțământ contact");
  await adopt(p.id, "consent_gdpr_health_data", "consent", "Consimțământ date de sănătate");
  await adopt(p.id, "consent_audio_recording", "consent", "Consimțământ înregistrare");
  await adopt(p.id, "intake_generic", "previsit_intake", "Chestionar");
  const [vt] = await db1.insert(visitTypes).values({ practiceId: p.id, name: "Consult", specialty: "cardiologie", durationMin: 30 }).returning({ id: visitTypes.id });
  visitTypeId = vt.id;
});

async function book(patient: { name: string; email?: string; dateOfBirth?: string; guardian?: { name: string; relation: "mamă"; phone: string; email: string } }) {
  const booked = await bookAppointmentForContext(
    ctx,
    {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + (5 + Math.random() * 20) * 86_400_000),
      channel: "staff",
      patient: { name: patient.name, phone: `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email: patient.email, dateOfBirth: patient.dateOfBirth, guardian: patient.guardian },
    },
    { email: async () => true },
  );
  if (!booked.ok) throw new Error(JSON.stringify(booked));
  return booked;
}

const assignment = async (id: string) =>
  (await admin`select status, channel, completed_by from tier2.form_assignment where id = ${id}`)[0];

describe("the forms in the patient portal (#88)", () => {
  it("lists what each Programare owes, and fills it as the account, through the funnel's record", async () => {
    const email = mail();
    const { appointmentId, patientId } = await book({ name: "Ana Pop", email, dateOfBirth: "1985-01-01" });
    const me = account(email);

    const [due] = await portalFormsDue(me);
    expect(due).toMatchObject({ appointmentId, patientId });
    expect(due.toFill).toBeGreaterThan(0);

    const page = await portalFormsForAppointment(me, appointmentId);
    expect(page?.forChild).toBeNull();
    const consent = page!.forms.find((f) => f.isConsent)!;
    expect(await submitPortalForm(me, consent.assignmentId, { acord: true })).toMatchObject({ ok: true });

    expect(await assignment(consent.assignmentId)).toEqual({ status: "completed", channel: "portal", completed_by: "patient" });
    const [answer] = await admin`select appointment_ref from tier2.intake_responses where assignment_ref = ${consent.assignmentId}`;
    expect(answer.appointment_ref).toBe(appointmentId);
    const consents = await admin`select method, signed_by from tier2.consents where patient_id = ${patientId}`;
    expect(consents).toEqual([{ method: "portal", signed_by: "patient" }]);

    // Filled once: the second time it is no longer open.
    expect(await submitPortalForm(me, consent.assignmentId, { acord: true })).toEqual({ ok: false, reason: "invalid" });

    // Every remote form done closes the e-mail invitation, like from the link.
    for (const f of page!.forms.filter((x) => x.assignmentId !== consent.assignmentId)) {
      expect(await submitPortalForm(me, f.assignmentId, { acord: true })).toMatchObject({ ok: true });
    }
    const invitations = await admin`select status from tier2.patient_invitation where appointment_ref = ${appointmentId}`;
    expect(invitations.every((i) => i.status === "completed")).toBe(true);
  });

  it("refuses an answer that does not fit the form, and writes nothing", async () => {
    const email = mail();
    const { appointmentId } = await book({ name: "Dan Pop", email, dateOfBirth: "1980-01-01" });
    const me = account(email);
    const form = (await portalFormsForAppointment(me, appointmentId))!.forms[0];
    expect(await submitPortalForm(me, form.assignmentId, { acord: "nu" })).toEqual({ ok: false, reason: "validation" });
    expect((await assignment(form.assignmentId)).status).not.toBe("completed");
  });

  it("an Aparținător fills a child's forms; a consent needs the declaration", async () => {
    const parent = mail();
    const { appointmentId, patientId } = await book({
      name: "Luca Ene",
      dateOfBirth: "2018-04-04",
      guardian: { name: "Maria Ene", relation: "mamă", phone: "0722000111", email: parent },
    });
    const me = account(parent);
    const page = await portalFormsForAppointment(me, appointmentId);
    expect(page?.forChild).toBe("Luca");
    expect(page?.guardianDeclaration).toBeTruthy();
    const consent = page!.forms.find((f) => f.isConsent)!;
    expect(await submitPortalForm(me, consent.assignmentId, { acord: true })).toEqual({ ok: false, reason: "guardian_declaration" });
    expect(await submitPortalForm(me, consent.assignmentId, { acord: true }, { guardianDeclared: true })).toMatchObject({ ok: true });
    expect(await assignment(consent.assignmentId)).toMatchObject({ completed_by: "guardian", channel: "portal" });
    const [signed] = await admin`select signed_by, signer_name from tier2.consents where patient_id = ${patientId}`;
    expect(signed).toEqual({ signed_by: "guardian", signer_name: "Maria Ene" });
  });

  it("gives another account nothing, through the code or straight at the database", async () => {
    const { appointmentId } = await book({ name: "Victor Stan", email: mail(), dateOfBirth: "1970-01-01" });
    const [victim] = await admin`select id, practice_id, appointment_ref, form_template_version from tier2.form_assignment
                                 where appointment_ref = ${appointmentId} and not in_office_only limit 1`;
    const stranger = account(mail());
    await book({ name: "Altcineva Străin", email: stranger.email, dateOfBirth: "1990-01-01" });

    expect(await portalFormsForAppointment(stranger, appointmentId)).toEqual({ forms: [], inOffice: [], forChild: null, guardianDeclaration: null });
    expect(await submitPortalForm(stranger, victim.id, { acord: true })).toEqual({ ok: false, reason: "invalid" });

    // The database itself, in the stranger's portal context (0123).
    const updated = await runWithPatientContext(stranger, (tx) =>
      tx.execute(sql`update tier2.form_assignment set status = 'completed', completed_at = now(), completed_by = 'patient', channel = 'portal' where id = ${victim.id} returning id`),
    );
    expect(updated).toHaveLength(0);
    const [version] = await db1.select({ id: formTemplateVersions.id }).from(formTemplateVersions).limit(1);
    await expect(
      runWithPatientContext(stranger, (tx) =>
        tx.execute(sql`insert into tier2.intake_responses (practice_id, appointment_ref, assignment_ref, template_version_id, responses)
                       values (${victim.practice_id}, ${victim.appointment_ref}, ${victim.id}, ${version.id}, '{}'::jsonb)`),
      ),
    ).rejects.toThrow();
    expect((await assignment(victim.id)).status).not.toBe("completed");
  });

  it("leaves a form signed only at the cabinet to the cabinet", async () => {
    const email = mail();
    const { appointmentId } = await book({ name: "Ioana Cabinet", email, dateOfBirth: "1975-01-01" });
    const me = account(email);
    const inOffice = await admin`select id from tier2.form_assignment where appointment_ref = ${appointmentId} and in_office_only`;
    expect(inOffice.length).toBeGreaterThan(0);
    for (const row of inOffice) {
      expect(await submitPortalForm(me, row.id, { acord: true })).toEqual({ ok: false, reason: "in_office_only" });
      // Nor straight at the database.
      const touched = await runWithPatientContext(me, (tx) =>
        tx.execute(sql`update tier2.form_assignment set status = 'completed', completed_at = now(), completed_by = 'patient', channel = 'portal' where id = ${row.id} returning id`),
      );
      expect(touched).toHaveLength(0);
    }
  });
});

describe("the invitation e-mail with patient accounts on (#88)", () => {
  it("leads the button to the Programare's forms in the portal, and keeps the QR for the tablet", async () => {
    vi.stubEnv("PATIENT_ACCOUNTS_ENABLED", "1");
    vi.stubEnv("APP_URL", "https://app.exemplu.ro");
    const { appointmentId } = await book({ name: "Rares Mail", email: mail(), dateOfBirth: "1988-01-01" });
    const [invitation] = await admin`select id from tier2.patient_invitation where appointment_ref = ${appointmentId}`;
    const mails: PatientEmail[] = [];
    const result = await sendInvitation({
      practiceId: ctx.practiceId,
      invitationId: invitation.id,
      transports: { email: async (m) => (mails.push(m), true) },
    });
    expect(result.ok).toBe(true);
    const [m] = mails;
    expect(m.html).toContain(`href="https://app.exemplu.ro/portal/programari/${appointmentId}#formulare"`);
    expect(m.html).toContain("Completează în portal");
    expect(m.html).not.toMatch(/href="[^"]*\/f\//);
    expect(m.attachments?.[0]).toMatchObject({ filename: "formulare-qr.png", contentId: "formulare-qr" });
  });
});
