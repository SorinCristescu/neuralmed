import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import {
  proposeBooking,
  proposeCancellation,
  proposeFollowupMessage,
} from "@/features/assistant/server/tools.write";
import { NOTES_OFF_RO } from "@/features/physician-notes/notes";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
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

// TASK-103 (CI-blocking, live DB): write tools produce PROPOSALS only —
// a full agent turn that "books" leaves ZERO appointment rows; the commit
// engine accepts the proposal payload only when explicitly invoked (the
// confirmation click's server action path).

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_ap_${suffix}`, name: "Cabinet AP", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mkDoc = async (name: string) => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: name })
      .returning({ id: members.id });
    return m.id;
  };
  const docA = await mkDoc("Dr. AP");
  const docB = await mkDoc("Dr. BP");
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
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

  const patientId = randomUUID();
  const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  await runWithPracticeContext(ctx(docA), async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, created_by_practice_id)
      values (${patientId}, 'Maria Ionescu AP', ${phone}, ${practice.id})
    `);
    await tx.execute(sql`
      insert into tier2.visits (practice_id, physician_id, patient_id, note_template_version_id, status, started_at)
      values (${practice.id}, ${docA}, ${patientId}, ${ver.id}, 'confirmed', now())
    `);
  });

  return { practiceId: practice.id, docA, docB, ctx, patientId, phone, visitTypeId: vt.id };
}

const countAppointments = (practiceId: string) =>
  db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(eq(appointments.practiceId, practiceId));

describe("assistant proposals (TASK-103)", () => {
  it("a full agent turn that proposes a booking commits NOTHING", async () => {
    const s = await seed();
    const startsAt = new Date(Date.now() + 3 * 86_400_000).toISOString();

    let call = 0;
    const scripted: typeof runClaude = async () => {
      call++;
      if (call === 1) {
        return {
          content: [
            {
              type: "tool_use",
              id: "t1",
              name: "proposeBooking",
              input: { patientName: "Maria Ionescu AP", startsAtIso: startsAt },
            },
          ],
        } as unknown as Awaited<ReturnType<typeof runClaude>>;
      }
      return {
        content: [{ type: "text", text: "Am pregătit propunerea — confirmați pe card." }],
      } as unknown as Awaited<ReturnType<typeof runClaude>>;
    };

    const result = await runAssistantTurn(
      s.ctx(s.docA),
      { physicianName: "Dr. AP", history: [{ role: "user", content: "programează-o pe Maria joi" }] },
      { runClaudeFn: scripted },
    );

    // The proposal exists as a card…
    const proposalCard = result.cards.find((c) => c.tool === "proposeBooking");
    expect(proposalCard).toBeDefined();
    const data = proposalCard!.data as { ok: true; proposal: { kind: string; patientPhone: string } };
    expect(data.ok).toBe(true);
    expect(data.proposal.kind).toBe("booking");
    expect(data.proposal.patientPhone).toBe(s.phone);

    // …and NOTHING was committed by the turn.
    expect(await countAppointments(s.practiceId)).toHaveLength(0);
  });

  it("the commit engine accepts the proposal payload only when explicitly invoked", async () => {
    const s = await seed();
    const startsAt = new Date(Date.now() + 4 * 86_400_000).toISOString();
    const proposed = await proposeBooking(s.ctx(s.docA), {
      patientName: "Maria Ionescu AP",
      startsAtIso: startsAt,
    });
    expect(proposed.ok).toBe(true);
    if (!proposed.ok || proposed.proposal.kind !== "booking") return;

    // Simulate the confirmation click's commit (the server action wraps this
    // same engine behind the Clerk physician gate).
    const committed = await bookAppointmentForContext(s.ctx(s.docA), {
      visitTypeId: proposed.proposal.visitTypeId,
      physicianId: s.docA,
      startsAt: proposed.proposal.startsAtIso,
      patient: {
        name: proposed.proposal.patientName,
        phone: proposed.proposal.patientPhone,
      },
      channel: "staff",
    });
    expect("ok" in committed && committed.ok).toBe(true);
    expect(await countAppointments(s.practiceId)).toHaveLength(1);
  });

  it("cancel/reschedule proposals only see the physician's OWN appointments", async () => {
    const s = await seed();
    // Book under docA; docB then proposes a cancellation for the same patient.
    const startsAt = new Date(Date.now() + 5 * 86_400_000);
    const booked = await bookAppointmentForContext(s.ctx(s.docA), {
      visitTypeId: s.visitTypeId,
      physicianId: s.docA,
      startsAt,
      patient: { name: "Maria Ionescu AP", phone: s.phone },
      channel: "staff",
    });
    expect("ok" in booked && booked.ok).toBe(true);

    const own = await proposeCancellation(s.ctx(s.docA), { patientName: "Maria Ionescu AP" });
    expect(own.ok).toBe(true);

    // docB never treated Maria → resolution refuses before any appointment
    // is even named.
    const foreign = await proposeCancellation(s.ctx(s.docB), { patientName: "Maria Ionescu AP" });
    expect(foreign.ok).toBe(false);
  });

  it("a message to a patient becomes a proposed Notă de la medic — nothing is sent until the Medic confirms (#92)", async () => {
    const s = await seed();
    const booked = await bookAppointmentForContext(s.ctx(s.docA), {
      visitTypeId: s.visitTypeId,
      physicianId: s.docA,
      startsAt: new Date(Date.now() + 6 * 86_400_000),
      patient: { name: "Elena Nota AP", phone: s.phone },
      channel: "staff",
    });
    expect("ok" in booked && booked.ok).toBe(true);
    const message = "Rezultatele sunt bune. Continuați tratamentul încă o lună.";

    // The portal off: nowhere to send it, and the assistant says so.
    expect(await proposeFollowupMessage(s.ctx(s.docA), { patientName: "Elena Nota AP", message }, { enabled: false })).toEqual({
      ok: false,
      reason: NOTES_OFF_RO,
    });

    const proposed = await proposeFollowupMessage(s.ctx(s.docA), { patientName: "Elena Nota AP", message }, { enabled: true });
    expect(proposed).toMatchObject({ ok: true, proposal: { kind: "physician_note", patientName: "Elena Nota AP", body: message } });
    // Another physician's patient: refused before anything is proposed.
    expect((await proposeFollowupMessage(s.ctx(s.docB), { patientName: "Elena Nota AP", message }, { enabled: true })).ok).toBe(false);

    // A proposal writes nothing.
    const notes = await runWithPracticeContext(s.ctx(s.docA), async (tx) =>
      (await tx.execute(sql`select id from tier2.physician_notes`)) as unknown as { id: string }[],
    );
    expect(notes).toHaveLength(0);
  });
});
