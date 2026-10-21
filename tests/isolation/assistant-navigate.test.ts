import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import {
  findAppointment,
  findPatientForNavigation,
  openScreen,
} from "@/features/assistant/server/tools.navigate";
import type { runClaude } from "@/lib/ai/client";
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

// Navigation tools (docs/plans/asistent-ghid-si-navigare.md, step 3; live
// DB): a doctor opens only their own patients, visits and appointments. A
// same-practice colleague's patient is never found and never navigable, even
// with the right id in hand.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_nav_${suffix}`, name: "Cabinet NAV", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mkDoc = async (name: string) => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: name, specialty: "cardiologie" })
      .returning({ id: members.id });
    return m.id;
  };
  const docA = await mkDoc("Dr. A");
  const docB = await mkDoc("Dr. B");
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
  const [tmpl] = await db1
    .insert(formTemplates)
    .values({ practiceId: practice.id, kind: "clinical_note", name: "N", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({ templateId: tmpl.id, version: 1, schema: { title: "N", locale: "ro", fields: [] }, publishedAt: new Date() })
    .returning({ id: formTemplateVersions.id });

  const ctx = (memberId: string): PracticeContext => ({
    practiceId: practice.id,
    memberId,
    isAdmin: false,
    clinicalRole: "physician",
  });

  const patientA = randomUUID();
  const startsAt = new Date(Date.now() + 2 * 3600_000);
  const [appt] = await db1
    .insert(appointments)
    .values({
      practiceId: practice.id,
      physicianId: docA,
      visitTypeId: vt.id,
      patientRef: patientA,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 1800_000),
      status: "booked",
      channel: "staff",
    })
    .returning({ id: appointments.id });

  const visitId = await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientA}, 'Ana Navigare NAV', ${practice.id})
    `);
    const [v] = (await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${docA}, ${patientA}, ${ver.id}, 'confirmed', now())
      returning id
    `)) as unknown as { id: string }[];
    return v.id;
  });

  return { ctx, docA, docB, patientA, appointmentId: appt.id, visitId };
}

describe("assistant navigation scoping", () => {
  it("opens my patient, visit and appointment; a colleague opens none of them", async () => {
    const s = await seed();
    const a = s.ctx(s.docA);
    const b = s.ctx(s.docB);

    expect(await openScreen(a, { screen: "patient", params: { patientId: s.patientA } })).toMatchObject({
      kind: "navigate",
      href: `/patients/${s.patientA}`,
      label: "Ana Navigare NAV · Fișa pacientului",
    });
    expect((await openScreen(a, { screen: "visit", params: { visitId: s.visitId } })).kind).toBe("navigate");
    expect((await openScreen(a, { screen: "appointments", params: { appointmentId: s.appointmentId } })).kind).toBe("navigate");

    expect((await openScreen(b, { screen: "patient", params: { patientId: s.patientA } })).kind).toBe("refused");
    expect((await openScreen(b, { screen: "visit", params: { visitId: s.visitId } })).kind).toBe("refused");
    expect((await openScreen(b, { screen: "appointments", params: { appointmentId: s.appointmentId } })).kind).toBe("refused");
  });

  it("finds my patient and appointment by name; the colleague finds nothing", async () => {
    const s = await seed();
    expect((await findPatientForNavigation(s.ctx(s.docA), { name: "Navigare" })).candidates).toEqual([
      expect.objectContaining({ patientId: s.patientA, fullName: "Ana Navigare NAV" }),
    ]);
    expect((await findPatientForNavigation(s.ctx(s.docB), { name: "Navigare" })).candidates).toEqual([]);
    expect((await findAppointment(s.ctx(s.docA), { patientName: "navigare" })).candidates).toEqual([
      expect.objectContaining({ appointmentId: s.appointmentId }),
    ]);
    expect((await findAppointment(s.ctx(s.docB), { patientName: "navigare" })).candidates).toEqual([]);
  });

  it("a scripted turn finds the patient, then returns a navigate card", async () => {
    const s = await seed();
    let call = 0;
    const scripted: typeof runClaude = async () => {
      call++;
      const content =
        call === 1
          ? [{ type: "tool_use", id: "t1", name: "findPatientForNavigation", input: { name: "Navigare" } }]
          : call === 2
            ? [{ type: "tool_use", id: "t2", name: "openScreen", input: { screen: "patient", params: { patientId: s.patientA } } }]
            : [{ type: "text", text: "Am deschis fișa Anei Navigare." }];
      return { content } as unknown as Awaited<ReturnType<typeof runClaude>>;
    };
    const result = await runAssistantTurn(
      s.ctx(s.docA),
      { physicianName: "Dr. A", history: [{ role: "user", content: "Arată-mi fișa Anei Navigare" }] },
      { runClaudeFn: scripted },
    );
    expect(result.cards.map((c) => c.tool)).toEqual(["findPatientForNavigation", "openScreen"]);
    expect(result.cards[1].data).toEqual({
      kind: "navigate",
      href: `/patients/${s.patientA}`,
      label: "Ana Navigare NAV · Fișa pacientului",
    });
  });
});
