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
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// TASK-051 (CI-blocking, live DB, scripted model): the agent loop drives the
// REAL calendar functions under the member-less system context. The Claude
// side is a deterministic script (no network) — US-011a's booking semantics
// ("any cardiologist" → earliest across doctors; named doctor → only theirs)
// are asserted against real listSlots/book writes.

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
      whatsappNumber: `+4074${suffix.replace(/\D/g, "0").slice(0, 7)}`,
    })
    .returning({ id: practices.id });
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
    memberRole: "assistant",
  };

  return { practiceId, earlyDocId, lateDocId, visitTypeId: vt.id, staffCtx };
}

async function startThread(practiceId: string, body: string) {
  const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  const recorded = await recordInboundWhatsAppMessage({
    practiceId,
    patientPhone: phone,
    body,
    twilioSid: `SM${randomUUID().replace(/-/g, "")}`,
  });
  if (recorded.duplicate) throw new Error("unexpected duplicate");
  return { phone, conversationId: recorded.conversationId };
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

describe("reception agent (TASK-051, scripted model over real calendar)", () => {
  it("'any cardiologist' books the earliest slot across all doctors (US-011a)", async () => {
    const clinic = await seedClinic();
    const thread = await startThread(clinic.practiceId, "As dori o programare la cardiologie, oricare medic");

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

    // Transparency line opens the first reply (FR-016), then the model text.
    expect(reply).toContain("asistentul virtual");
    expect(reply).toContain("Cabinet Agent");
    expect(reply).toContain("Programarea a fost creată.");

    // The booking landed on the EARLY doctor (earliest slot across clinic).
    const [appt] = (await db1.execute(sql`
      select physician_id, channel, status from tier1.appointments
      where practice_id = ${clinic.practiceId}
    `)) as unknown as { physician_id: string; channel: string }[];
    expect(appt.physician_id).toBe(clinic.earlyDocId);
    expect(appt.channel).toBe("whatsapp");

    // Thread got the reply persisted; failedTurns reset.
    const row = await readThread(clinic.staffCtx, thread.conversationId);
    expect(row.messages.map((m) => m.role)).toEqual(["patient", "agent"]);
    expect(row.state.failedTurns).toBe(0);

    // The system prompt carried the clinic data (providers + visit types).
    expect(script.calls[0].system).toContain("Dr. Devreme");
    expect(script.calls[0].system).toContain(clinic.visitTypeId);
    expect(script.calls[0].task).toBe("chat");
    expect(script.calls[0].source).toBe("patient_direct");
  });

  it("a named doctor restricts slots to that doctor (US-011a)", async () => {
    const clinic = await seedClinic();
    const thread = await startThread(clinic.practiceId, "Programare cu Dr. Târziu, vă rog");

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
        // Every offered slot belongs to the named doctor.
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

  it("handoff freezes the thread and later turns stay silent", async () => {
    const clinic = await seedClinic();
    const thread = await startThread(clinic.practiceId, "Vreau sa vorbesc cu un om");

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
    expect(reply).toContain(RECEPTION_HANDOFF_RO);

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
    const thread = await startThread(clinic.practiceId, "buna ziua");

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
    const thread = await startThread(clinic.practiceId, "prima incercare");

    // Turn 1: both tiers fail → fallback + failedTurns 1.
    const failing = () => {
      throw new Error("model unavailable");
    };
    const script1 = scriptedClaude([failing, failing]);
    const reply1 = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script1.fn },
    );
    expect(reply1).toContain(RECEPTION_FALLBACK_RO);
    let row = await readThread(clinic.staffCtx, thread.conversationId);
    expect(row.state.failedTurns).toBe(1);
    expect(row.state.botFrozen).toBeUndefined();

    // Patient writes again; turn 2 fails too → handoff + frozen.
    await recordInboundWhatsAppMessage({
      practiceId: clinic.practiceId,
      patientPhone: thread.phone,
      body: "a doua incercare",
      twilioSid: `SM${randomUUID().replace(/-/g, "")}`,
    });
    const script2 = scriptedClaude([failing, failing]);
    const reply2 = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script2.fn },
    );
    expect(reply2).toContain(RECEPTION_HANDOFF_RO);
    row = await readThread(clinic.staffCtx, thread.conversationId);
    expect(row.state.botFrozen).toBe(true);
  });
});
