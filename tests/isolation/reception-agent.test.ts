import { randomUUID } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { runReceptionAgent } from "@/features/reception/server/agent";
import { recordInboundWhatsAppMessage } from "@/features/reception/server/conversation";
import type { PracticeContext } from "@/lib/auth/context";
import type { runClaude, RunClaudeParams } from "@/lib/ai/client";
import {
  RECEPTION_FALLBACK_RO,
  RECEPTION_HANDOFF_RO,
} from "@/lib/ai/prompts/reception";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  bookAppointmentForContext,
} from "@/features/schedule/server/appointments";
import {
  cabinetTelephony,
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// TASK-051 (CI-blocking, live DB, scripted model): the agent loop drives the
// REAL calendar functions under the member-less system context. The Claude
// side is a deterministic script (no network) — US-011a's booking semantics
// ("any cardiologist" → earliest across doctors; named doctor → only theirs)
// are asserted against real listSlots/book writes. Phase-3 review additions:
// disclosure-before-model, appointment ownership, no-escalation-after-
// mutation.

type FakeStep = (params: RunClaudeParams) => Anthropic.Message;

function assistant(
  content: unknown[],
  stopReason: "end_turn" | "tool_use",
): Anthropic.Message {
  return {
    id: `msg_${randomUUID().slice(0, 8)}`,
    type: "message",
    role: "assistant",
    model: "scripted",
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  } as unknown as Anthropic.Message;
}

const text = (t: string) => ({ type: "text", text: t });
const toolUse = (name: string, input: unknown) => ({
  type: "tool_use",
  id: `tool_${randomUUID().slice(0, 8)}`,
  name,
  input,
});

function lastToolResult(params: RunClaudeParams): unknown {
  const last = params.messages[params.messages.length - 1];
  if (!Array.isArray(last.content)) throw new Error("no tool results yet");
  const block = last.content.find(
    (b) => typeof b === "object" && b !== null && b.type === "tool_result",
  ) as { content?: string } | undefined;
  if (!block?.content) throw new Error("missing tool_result content");
  return JSON.parse(block.content);
}

// A scripted runClaude: consumes one step per call, records every call.
function scriptedClaude(steps: FakeStep[]) {
  const calls: RunClaudeParams[] = [];
  let i = 0;
  const fn = (async (params: RunClaudeParams) => {
    calls.push(params);
    if (i >= steps.length) throw new Error("script exhausted");
    return steps[i++](params);
  }) as typeof runClaude;
  return { fn, calls };
}

async function seedClinic() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_agent_${suffix}`,
      name: "Cabinet Agent",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });
  const practiceId = practice.id;

  // Dr. Devreme works 09–17 every day; Dr. Târziu only 16–17. The earliest
  // slot across the clinic is therefore ALWAYS Dr. Devreme's.
  const seedDoc = async (name: string, startTime: string) => {
    const [doc] = await db1
      .insert(members)
      .values({
        practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: name,
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    for (let weekday = 0; weekday < 7; weekday++) {
      await db1.insert(memberAvailability).values({
        practiceId,
        memberId: doc.id,
        weekday,
        startTime,
        endTime: "17:00",
      });
    }
    return doc.id;
  };
  const earlyDocId = await seedDoc("Dr. Devreme", "09:00");
  const lateDocId = await seedDoc("Dr. Târziu", "16:00");

  const [vt] = await db1
    .insert(visitTypes)
    .values({
      practiceId,
      name: "Consultație cardiologie",
      specialty: "cardiologie",
      durationMin: 30,
    })
    .returning({ id: visitTypes.id });

  const [assistantMember] = await db1
    .insert(members)
    .values({
      practiceId,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "assistant",
      displayName: "Asistenta Agent",
    })
    .returning({ id: members.id });
  const staffCtx: PracticeContext = {
    practiceId,
    memberId: assistantMember.id,
    isAdmin: false,
    clinicalRole: "assistant",
  };

  return { practiceId, earlyDocId, lateDocId, visitTypeId: vt.id, staffCtx };
}

const sid = () => `SM${randomUUID().replace(/-/g, "")}`;
const phone = () =>
  `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

async function say(practiceId: string, patientPhone: string, body: string) {
  const recorded = await recordInboundWhatsAppMessage({
    practiceId,
    patientPhone,
    body,
    twilioSid: sid(),
  });
  if (recorded.duplicate) throw new Error("unexpected duplicate");
  return recorded.conversationId;
}

// Every thread's FIRST agent turn is the deterministic disclosure greeting
// (phase-3 review) — deliver it and prove the model was never consulted.
async function startDisclosedThread(
  practiceId: string,
  firstMessage: string,
  followUp: string,
) {
  const patient = phone();
  const conversationId = await say(practiceId, patient, firstMessage);
  const silent = scriptedClaude([]);
  const greeting = await runReceptionAgent(
    { practiceId, conversationId },
    { runClaudeFn: silent.fn },
  );
  expect(greeting).toContain("asistentul virtual");
  expect(silent.calls).toHaveLength(0);
  await say(practiceId, patient, followUp);
  return { patient, conversationId };
}

function readThread(ctx: PracticeContext, conversationId: string) {
  return runWithPracticeContext(ctx, async (tx) => {
    const rows = (await tx.execute(sql`
      select messages, state from tier2.conversations where id = ${conversationId}
    `)) as unknown as {
      messages: { role: string; body: string }[];
      state: Record<string, unknown>;
    }[];
    return rows[0];
  });
}

const TOMORROW = (() => {
  const d = new Date(Date.now() + 24 * 3600_000);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
})();

describe("reception agent (TASK-051 + phase-3 review, scripted model over real calendar)", () => {
  it("'any cardiologist' books the earliest slot across all doctors (US-011a)", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "As dori o programare la cardiologie",
      "Oricare medic e in regula",
    );

    const script = scriptedClaude([
      () =>
        assistant(
          [toolUse("list_slots", { visitTypeId: clinic.visitTypeId, from: TOMORROW })],
          "tool_use",
        ),
      (params) => {
        const result = lastToolResult(params) as {
          slots: { physicianId: string; startsAt: string; visitTypeId: string }[];
        };
        const earliest = result.slots[0];
        return assistant(
          [
            toolUse("book", {
              visitTypeId: earliest.visitTypeId,
              physicianId: earliest.physicianId,
              startsAt: earliest.startsAt,
              patientName: "Mihai Popescu",
            }),
          ],
          "tool_use",
        );
      },
      (params) => {
        const result = lastToolResult(params) as { ok: boolean };
        expect(result.ok).toBe(true);
        return assistant([text("Programarea a fost creată.")], "end_turn");
      },
    ]);

    const reply = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );
    expect(reply).toContain("Programarea a fost creată.");

    // The booking landed on the EARLY doctor (earliest slot across clinic).
    const [appt] = (await db1.execute(sql`
      select physician_id, channel from tier1.appointments
      where practice_id = ${clinic.practiceId}
    `)) as unknown as { physician_id: string; channel: string }[];
    expect(appt.physician_id).toBe(clinic.earlyDocId);
    expect(appt.channel).toBe("whatsapp");

    // Thread: patient, greeting, patient, reply; failedTurns reset.
    const row = await readThread(clinic.staffCtx, thread.conversationId);
    expect(row.messages.map((m) => m.role)).toEqual([
      "patient",
      "agent",
      "patient",
      "agent",
    ]);
    expect(row.state.failedTurns).toBe(0);
    expect(row.state.transparencySent).toBe(true);

    // The system prompt carried the clinic data (providers + visit types).
    expect(script.calls[0].system).toContain("Dr. Devreme");
    expect(script.calls[0].system).toContain(clinic.visitTypeId);
    expect(script.calls[0].task).toBe("chat");
    expect(script.calls[0].source).toBe("patient_direct");
  });

  it("a named doctor restricts slots to that doctor (US-011a)", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Buna ziua",
      "Programare cu Dr. Târziu, vă rog",
    );

    const script = scriptedClaude([
      () =>
        assistant(
          [
            toolUse("list_slots", {
              visitTypeId: clinic.visitTypeId,
              physicianId: clinic.lateDocId,
              from: TOMORROW,
            }),
          ],
          "tool_use",
        ),
      (params) => {
        const result = lastToolResult(params) as {
          slots: { physicianId: string; startsAt: string; visitTypeId: string }[];
        };
        expect(result.slots.length).toBeGreaterThan(0);
        for (const slot of result.slots) {
          expect(slot.physicianId).toBe(clinic.lateDocId);
        }
        return assistant(
          [
            toolUse("book", {
              visitTypeId: clinic.visitTypeId,
              physicianId: result.slots[0].physicianId,
              startsAt: result.slots[0].startsAt,
              patientName: "Ioana Georgescu",
            }),
          ],
          "tool_use",
        );
      },
      () => assistant([text("Gata, sunteți programată.")], "end_turn"),
    ]);

    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );

    const [appt] = (await db1.execute(sql`
      select physician_id from tier1.appointments where practice_id = ${clinic.practiceId}
    `)) as unknown as { physician_id: string }[];
    expect(appt.physician_id).toBe(clinic.lateDocId);
  });

  it("cancel/reschedule refuse an appointmentId that is not the caller's (ownership)", async () => {
    const clinic = await seedClinic();
    // Another patient's appointment, booked by staff.
    const victimBooking = await bookAppointmentForContext(clinic.staffCtx, {
      visitTypeId: clinic.visitTypeId,
      physicianId: clinic.earlyDocId,
      startsAt: (() => {
        const d = new Date(Date.now() + 2 * 86_400_000);
        d.setHours(10, 0, 0, 0);
        return d;
      })(),
      patient: { name: "Victimă Test", phone: phone() },
      channel: "staff",
    });
    if (!("ok" in victimBooking) || !victimBooking.ok) throw new Error("seed failed");

    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Buna ziua",
      `anuleaza programarea ${victimBooking.appointmentId}`,
    );

    const script = scriptedClaude([
      () =>
        assistant(
          [toolUse("cancel", { appointmentId: victimBooking.appointmentId })],
          "tool_use",
        ),
      (params) => {
        const result = lastToolResult(params) as {
          ok: boolean;
          error?: { code: string };
        };
        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe("GONE");
        return assistant([text("Nu am găsit această programare.")], "end_turn");
      },
    ]);

    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );

    // The victim's appointment is untouched.
    const [appt] = (await db1.execute(sql`
      select status from tier1.appointments where id = ${victimBooking.appointmentId}
    `)) as unknown as { status: string }[];
    expect(appt.status).toBe("booked");
  });

  it("a successful mutation blocks the Sonnet replay (no double booking)", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Programare va rog",
      "cat mai devreme",
    );

    const script = scriptedClaude([
      () =>
        assistant(
          [toolUse("list_slots", { visitTypeId: clinic.visitTypeId, from: TOMORROW })],
          "tool_use",
        ),
      (params) => {
        const result = lastToolResult(params) as {
          slots: { physicianId: string; startsAt: string; visitTypeId: string }[];
        };
        return assistant(
          [
            toolUse("book", {
              visitTypeId: result.slots[0].visitTypeId,
              physicianId: result.slots[0].physicianId,
              startsAt: result.slots[0].startsAt,
              patientName: "Pacient Escaladare",
            }),
          ],
          "tool_use",
        );
      },
      // Haiku booked, then returns an EMPTY reply → low confidence. The
      // escalation must NOT run (the script would throw 'script exhausted'
      // if a 4th call happened — and the fallback reply proves the path).
      () => assistant([], "end_turn"),
    ]);

    const reply = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );
    expect(reply).toBe(RECEPTION_FALLBACK_RO);
    expect(script.calls.map((c) => c.task)).toEqual(["chat", "chat", "chat"]);

    const appts = (await db1.execute(sql`
      select id from tier1.appointments where practice_id = ${clinic.practiceId}
    `)) as unknown as unknown[];
    expect(appts).toHaveLength(1);
  });

  it("handoff freezes the thread and later turns stay silent", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Buna ziua",
      "Vreau sa vorbesc cu un om",
    );

    const script = scriptedClaude([
      () =>
        assistant(
          [toolUse("handoff", { reason: "pacientul cere un om" })],
          "tool_use",
        ),
    ]);
    const reply = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );
    expect(reply).toBe(RECEPTION_HANDOFF_RO);

    const row = await readThread(clinic.staffCtx, thread.conversationId);
    expect(row.state.botFrozen).toBe(true);
    expect(
      (row.state.handoff as { reason: string } | undefined)?.reason,
    ).toBe("pacientul cere un om");

    // Frozen thread: the next agent invocation must not call the model.
    const silent = scriptedClaude([]);
    const nextReply = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: silent.fn },
    );
    expect(nextReply).toBeNull();
    expect(silent.calls).toHaveLength(0);
  });

  it("low-confidence Haiku turn escalates to Sonnet once (FR-016)", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "salut",
      "as vrea niste informatii",
    );

    const script = scriptedClaude([
      () => assistant([], "end_turn"), // Haiku: empty reply → low confidence
      () => assistant([text("Cu ce vă pot ajuta?")], "end_turn"), // Sonnet
    ]);
    const reply = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );

    expect(reply).toContain("Cu ce vă pot ajuta?");
    expect(script.calls.map((c) => c.task)).toEqual(["chat", "chat_escalated"]);
  });

  it("second consecutive failed turn hands off to staff (US-009 edge)", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "prima incercare",
      "prima intrebare",
    );

    const failing = () => {
      throw new Error("model unavailable");
    };
    const script1 = scriptedClaude([failing, failing]);
    const reply1 = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script1.fn },
    );
    expect(reply1).toBe(RECEPTION_FALLBACK_RO);
    let row = await readThread(clinic.staffCtx, thread.conversationId);
    expect(row.state.failedTurns).toBe(1);
    expect(row.state.botFrozen).toBeUndefined();

    await say(clinic.practiceId, thread.patient, "a doua incercare");
    const script2 = scriptedClaude([failing, failing]);
    const reply2 = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script2.fn },
    );
    expect(reply2).toBe(RECEPTION_HANDOFF_RO);
    row = await readThread(clinic.staffCtx, thread.conversationId);
    expect(row.state.botFrozen).toBe(true);
  });
});
