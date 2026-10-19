import { randomUUID } from "node:crypto";

import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { markNoShows } from "@/features/schedule/server/no-show";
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

// An unconfirmed appointment whose start time has passed becomes no_show —
// unless its consultation was already started, or it was confirmed.

const MIN = 60_000;

async function seed() {
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_ns_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Neprezentări",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const practiceId = practice.id;
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId,
      clerkUserId: `user_ns_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Test",
    })
    .returning({ id: members.id });
  const [tpl] = await db1
    .insert(formTemplates)
    .values({ practiceId, kind: "clinical_note", name: "Notă", status: "active", currentVersion: 1 })
    .returning({ id: formTemplates.id });
  const [ver] = await db1
    .insert(formTemplateVersions)
    .values({
      templateId: tpl.id,
      version: 1,
      schema: { title: "Notă", locale: "ro", fields: [{ key: "n", label: "N", type: "text", required: false }] },
      publishedAt: new Date(),
    })
    .returning({ id: formTemplateVersions.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId, name: "Consultație", specialty: "cardiologie", noteTemplateId: tpl.id })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };

  const patientId = randomUUID();
  await runWithPracticeContext(ctx, (tx) =>
    tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, 'Pacient Absent', ${practiceId})
    `),
  );

  const now = Date.now();
  const make = async (offsetMin: number, status: "booked" | "confirmed") => {
    const startsAt = new Date(now + offsetMin * MIN);
    const [a] = await db1
      .insert(appointments)
      .values({
        practiceId,
        physicianId: doc.id,
        visitTypeId: vt.id,
        patientRef: patientId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 10 * MIN),
        status,
        channel: "staff",
      })
      .returning({ id: appointments.id });
    return a.id;
  };

  return { ctx, practiceId, patientId, doctorId: doc.id, versionId: ver.id, make };
}

async function statusOf(ids: string[]) {
  const rows = await db1
    .select({ id: appointments.id, status: appointments.status })
    .from(appointments)
    .where(inArray(appointments.id, ids));
  return Object.fromEntries(rows.map((r) => [r.id, r.status]));
}

describe("markNoShows", () => {
  it("marks a past unconfirmed appointment, and only that one", async () => {
    const s = await seed();
    const missed = await s.make(-60, "booked");
    const upcoming = await s.make(60, "booked");
    const lateButConfirmed = await s.make(-120, "confirmed");

    const r = await markNoShows(new Date(), { practiceIds: [s.practiceId] });
    expect(r.marked).toBe(1);
    expect(await statusOf([missed, upcoming, lateButConfirmed])).toEqual({
      [missed]: "no_show",
      [upcoming]: "booked",
      [lateButConfirmed]: "confirmed",
    });
  });

  it("does not mark an appointment whose consultation was started", async () => {
    const s = await seed();
    const inRoom = await s.make(-30, "booked");
    await runWithPracticeContext(s.ctx, (tx) =>
      tx.execute(sql`
        insert into tier2.visits
          (practice_id, patient_id, physician_id, note_template_version_id,
           appointment_id, status, started_at)
        values (${s.practiceId}, ${s.patientId}, ${s.doctorId}, ${s.versionId},
                ${inRoom}, 'in_progress', now())
      `),
    );

    const r = await markNoShows(new Date(), { practiceIds: [s.practiceId] });
    expect(r.marked).toBe(0);
    const [row] = await db1
      .select({ status: appointments.status })
      .from(appointments)
      .where(eq(appointments.id, inRoom));
    expect(row.status).toBe("booked");
  });
});
