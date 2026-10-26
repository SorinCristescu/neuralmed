import { randomUUID } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { eq, sql } from "drizzle-orm";
import { formatInTimeZone } from "date-fns-tz";
import { describe, expect, it } from "vitest";

import { runReceptionAgent } from "@/features/reception/server/agent";
import { recordInboundMessage } from "@/features/reception/server/conversation";
import type { PracticeContext } from "@/lib/auth/context";
import type { runClaude, RunClaudeParams } from "@/lib/ai/client";
import {
  RECEPTION_FALLBACK_RO,
  RECEPTION_HANDOFF_RO,
} from "@/lib/ai/prompts/reception";
import { runWithPracticeContext } from "@/lib/db/session";
import { toE164 } from "@/lib/phone";
import { db1 } from "@/lib/db/tier1/client";
import {
  bookAppointmentForContext,
} from "@/features/schedule/server/appointments";
import {
  cabinetTelephony,
  memberAvailability,
  members,
  practices,
  stagedAction,
  visitTypes,
} from "@/lib/db/tier1/schema";

// TASK-051 (CI-blocking, live DB, scripted model): the agent loop drives the
// REAL calendar functions under the member-less system context. The Claude
// side is a deterministic script (no network) — US-011a's booking semantics
// ("any cardiologist" → earliest across doctors; named doctor → only theirs)
// are asserted against real listSlots/commit writes. Phase-3 review additions:
// disclosure-before-model, appointment ownership, no-escalation-after-
// mutation.
//
// ---------------------------------------------------------------------------
// REWRITTEN 2026-07-30 (audit W0-3). The previous version scripted `book` and
// `cancel` — one-shot write tools that no longer exist. The agent was rebuilt
// around stage → read-back → explicit confirmation → `commit_action` because
// the one-shot contract let the model report a booking it had never made
// (live call 2026-07-28; see the incident comment above handleConfirmationReply
// in agent.ts). The old file therefore asserted tenant isolation and booking
// semantics against a contract that had been deliberately removed — coverage
// that CI counted but that no longer touched the code under test.
//
// What changed in the assertions, and why each is now stronger:
//   * booking is two model steps (stage_booking → commit_action), and the
//     tests assert the calendar is still EMPTY between them — the staging
//     half of the invariant, which the old contract could not express;
//   * the ownership guard moved from commit-time to STAGE-time
//     (executeTool → ownsAppointment), so a foreign appointmentId is refused
//     before anything is staged at all;
//   * `commit_action` refuses unless `patientConfirmed` is explicitly true,
//     which is the property the rebuild exists to guarantee and which had no
//     test of any kind before this rewrite.
// ---------------------------------------------------------------------------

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

// ---- shapes the tools actually return (agent.ts executeTool) --------------

type SlotsResult = {
  slots: { physicianId: string; startsAt: string; visitTypeId: string }[];
};
/** stage_* success — staging writes NOTHING, by construction (staging.ts). */
type StagedResult = { stagedId: string; summary: string; committed: false };
/** stage_* refusal and commit_action failure. `error` is an object for the
 *  ownership guard (NOT_YOUR_APPOINTMENT) and a string from commitStagedAction. */
type FailureResult = { ok: false; error: { code?: string; message?: string } | string };
type CommitResult =
  | { ok: true; kind: string; appointmentId: string | null; summary: string }
  | FailureResult;

const errorCode = (e: FailureResult["error"]): string | undefined =>
  typeof e === "object" && e !== null ? e.code : undefined;
const errorText = (e: FailureResult["error"]): string =>
  typeof e === "string" ? e : (e?.message ?? "");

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
    // Random DIGITS — the old uuid-with-letters-zeroed form was near-constant
    // and collided with prior runs' rows on the unique twilio_number.
    twilioNumber: `+4031${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`,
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

let seq = 0;
const sid = () => `CA${randomUUID().replace(/-/g, "")}#${++seq}`;
const phone = () =>
  `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

async function say(practiceId: string, patientPhone: string, body: string) {
  const recorded = await recordInboundMessage({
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
  patient: string = phone(),
) {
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

// Make this phone a KNOWN patient the way life does: by booking through the
// production funnel, which owns the advisory lock and the name-resolution
// rules. A raw INSERT here would both bypass those and be a second way to
// create a patient in a codebase that deliberately has one.
async function seedKnownPatient(
  ctx: PracticeContext,
  input: { name: string; phone: string; physicianId: string; visitTypeId: string; daysAhead?: number },
) {
  const startsAt = new Date(Date.now() + (input.daysAhead ?? 3) * 86_400_000);
  startsAt.setUTCHours(9, 0, 0, 0);
  const booked = await bookAppointmentForContext(ctx, {
    physicianId: input.physicianId,
    visitTypeId: input.visitTypeId,
    startsAt: startsAt.toISOString(),
    channel: "staff",
    patient: { name: input.name, phone: input.phone },
  });
  if (!booked.ok) throw new Error(`seed booking failed: ${JSON.stringify(booked)}`);
  return booked;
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

const countAppointments = async (practiceId: string) =>
  (
    (await db1.execute(sql`
      select id from tier1.appointments where practice_id = ${practiceId}
    `)) as unknown as unknown[]
  ).length;

const countStagedActions = async (practiceId: string) =>
  (
    (await db1.execute(sql`
      select id from tier1.staged_action where practice_id = ${practiceId}
    `)) as unknown as unknown[]
  ).length;

const TOMORROW = (() => {
  const d = new Date(Date.now() + 24 * 3600_000);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
})();

describe("reception agent (TASK-051 + phase-3 review, scripted model over real calendar)", () => {
  it("'any cardiologist' stages then commits the earliest slot across all doctors (US-011a)", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "As dori o programare la cardiologie",
      "Oricare medic e in regula",
    );

    const script = scriptedClaude([
      () =>
        assistant(
          [toolUse("check_availability", { visitTypeId: clinic.visitTypeId, from: TOMORROW })],
          "tool_use",
        ),
      (params) => {
        const earliest = (lastToolResult(params) as SlotsResult).slots[0];
        return assistant(
          [
            toolUse("stage_booking", {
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
        // Staging returns the fixed read-back sentence and writes NOTHING.
        const staged = lastToolResult(params) as StagedResult;
        expect(staged.committed).toBe(false);
        expect(staged.summary).toContain("Mihai Popescu");
        expect(staged.summary).toContain("Confirmați?");
        return assistant(
          [toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })],
          "tool_use",
        );
      },
      (params) => {
        const result = lastToolResult(params) as CommitResult;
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
    // Recepția AI books on the phone: there is no WhatsApp (ADR-0002).
    expect(appt.channel).toBe("phone_ai");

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
    // A commit clears the pending stage — the thread must not offer to
    // confirm an action that already happened.
    expect(row.state.pendingStaged ?? null).toBeNull();

    // The system prompt carried the clinic data (providers + visit types).
    expect(script.calls[0].system).toContain("Dr. Devreme");
    expect(script.calls[0].system).toContain(clinic.visitTypeId);
    expect(script.calls[0].task).toBe("chat");
    expect(script.calls[0].source).toBe("patient_direct");
  });

  it("books the slot the patient heard even when the model writes the wrong UTC offset (26 Oct 2026)", async () => {
    // Live demo call, the day after Romania went back to +02:00: the model
    // offered 15:30, then staged "…T15:30:00+03:00" (14:30, a taken slot)
    // and the call looped on «Intervalul tocmai a fost ocupat».
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "As dori o programare la cardiologie",
      "Oricare medic e in regula",
    );
    let chosen = "";
    const script = scriptedClaude([
      () =>
        assistant(
          [toolUse("check_availability", { visitTypeId: clinic.visitTypeId, from: TOMORROW })],
          "tool_use",
        ),
      (params) => {
        const earliest = (lastToolResult(params) as SlotsResult).slots[0];
        chosen = earliest.startsAt;
        // Romania's wall clock for the slot, with the OTHER season's offset.
        const offset = formatInTimeZone(earliest.startsAt, "Europe/Bucharest", "XXX");
        const wrong = offset === "+02:00" ? "+03:00" : "+02:00";
        const wall = formatInTimeZone(earliest.startsAt, "Europe/Bucharest", "yyyy-MM-dd'T'HH:mm:ss");
        return assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: earliest.visitTypeId,
              physicianId: earliest.physicianId,
              startsAt: `${wall}${wrong}`,
              patientName: "Mihai Popescu",
            }),
          ],
          "tool_use",
        );
      },
      (params) => {
        const staged = lastToolResult(params) as StagedResult;
        // The read-back names the hour the patient was offered.
        expect(staged.summary).toContain(formatInTimeZone(chosen, "Europe/Bucharest", "HH:mm"));
        return assistant(
          [toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })],
          "tool_use",
        );
      },
      (params) => {
        expect((lastToolResult(params) as CommitResult).ok).toBe(true);
        return assistant([text("Programarea a fost creată.")], "end_turn");
      },
    ]);

    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );

    const [appt] = (await db1.execute(sql`
      select starts_at from tier1.appointments where practice_id = ${clinic.practiceId}
    `)) as unknown as { starts_at: Date | string }[];
    expect(new Date(appt.starts_at).toISOString()).toBe(new Date(chosen).toISOString());
  });

  it("staging alone writes nothing to the calendar (Invariant #3, the stage half)", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Buna ziua",
      "as vrea o programare",
    );

    const script = scriptedClaude([
      () =>
        assistant(
          [toolUse("check_availability", { visitTypeId: clinic.visitTypeId, from: TOMORROW })],
          "tool_use",
        ),
      (params) => {
        const earliest = (lastToolResult(params) as SlotsResult).slots[0];
        return assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: earliest.visitTypeId,
              physicianId: earliest.physicianId,
              startsAt: earliest.startsAt,
              patientName: "Andrei Nestagiat",
            }),
          ],
          "tool_use",
        );
      },
      // The model stops after the read-back, as it is instructed to: it waits
      // for the patient's "da" on the NEXT turn.
      () => assistant([text("Deci: Andrei Nestagiat. Confirmați?")], "end_turn"),
    ]);

    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );

    // Staged, read back — and the calendar is still empty.
    expect(await countStagedActions(clinic.practiceId)).toBe(1);
    expect(await countAppointments(clinic.practiceId)).toBe(0);

    // The stage is carried on the thread so the next turn can commit it.
    const row = await readThread(clinic.staffCtx, thread.conversationId);
    const pending = row.state.pendingStaged as { id: string; summary: string } | undefined;
    expect(pending?.id).toBeTruthy();
    expect(pending?.summary).toContain("Confirmați?");
  });

  it("commit_action refuses without an explicit patient confirmation", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Buna ziua",
      "programare va rog",
    );

    const script = scriptedClaude([
      () =>
        assistant(
          [toolUse("check_availability", { visitTypeId: clinic.visitTypeId, from: TOMORROW })],
          "tool_use",
        ),
      (params) => {
        const earliest = (lastToolResult(params) as SlotsResult).slots[0];
        return assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: earliest.visitTypeId,
              physicianId: earliest.physicianId,
              startsAt: earliest.startsAt,
              patientName: "Elena Neconfirmat",
            }),
          ],
          "tool_use",
        );
      },
      (params) => {
        const staged = lastToolResult(params) as StagedResult;
        // The model tries to commit while the patient has said nothing.
        return assistant(
          [toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: false })],
          "tool_use",
        );
      },
      (params) => {
        const result = lastToolResult(params) as FailureResult;
        expect(result.ok).toBe(false);
        expect(errorText(result.error)).toContain("Confirmarea pacientului");
        return assistant([text("Confirmați programarea?")], "end_turn");
      },
    ]);

    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );

    // Nothing was written. This is the property the stage/commit split exists
    // to guarantee: the model cannot commit by asserting a confirmation it
    // never received, nor by omitting the field.
    expect(await countAppointments(clinic.practiceId)).toBe(0);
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
            toolUse("check_availability", {
              visitTypeId: clinic.visitTypeId,
              physicianId: clinic.lateDocId,
              from: TOMORROW,
            }),
          ],
          "tool_use",
        ),
      (params) => {
        const result = lastToolResult(params) as SlotsResult;
        expect(result.slots.length).toBeGreaterThan(0);
        for (const slot of result.slots) {
          expect(slot.physicianId).toBe(clinic.lateDocId);
        }
        return assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: clinic.visitTypeId,
              physicianId: result.slots[0].physicianId,
              startsAt: result.slots[0].startsAt,
              patientName: "Ioana Georgescu",
            }),
          ],
          "tool_use",
        );
      },
      (params) => {
        const staged = lastToolResult(params) as StagedResult;
        return assistant(
          [toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })],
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

  it("stage_cancellation refuses an appointmentId that is not the caller's (ownership)", async () => {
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
          [toolUse("stage_cancellation", { appointmentId: victimBooking.appointmentId })],
          "tool_use",
        ),
      (params) => {
        const result = lastToolResult(params) as FailureResult;
        expect(result.ok).toBe(false);
        expect(errorCode(result.error)).toBe("GONE");
        return assistant([text("Nu am găsit această programare.")], "end_turn");
      },
    ]);

    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );

    // The victim's appointment is untouched...
    const [appt] = (await db1.execute(sql`
      select status from tier1.appointments where id = ${victimBooking.appointmentId}
    `)) as unknown as { status: string }[];
    expect(appt.status).toBe("booked");

    // ...and the guard fired at STAGE time, so nothing was ever staged. A
    // foreign appointmentId never reaches a committable row.
    expect(await countStagedActions(clinic.practiceId)).toBe(0);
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
          [toolUse("check_availability", { visitTypeId: clinic.visitTypeId, from: TOMORROW })],
          "tool_use",
        ),
      (params) => {
        const earliest = (lastToolResult(params) as SlotsResult).slots[0];
        return assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: earliest.visitTypeId,
              physicianId: earliest.physicianId,
              startsAt: earliest.startsAt,
              patientName: "Pacient Escaladare",
            }),
          ],
          "tool_use",
        );
      },
      (params) => {
        const staged = lastToolResult(params) as StagedResult;
        return assistant(
          [toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })],
          "tool_use",
        );
      },
      // Haiku committed, then returns an EMPTY reply → low confidence. The
      // escalation must NOT run: replaying this turn from the same history
      // would commit a second time. A 5th call would throw 'script exhausted'.
      () => assistant([], "end_turn"),
    ]);

    const reply = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );
    expect(reply).toBe(RECEPTION_FALLBACK_RO);
    expect(script.calls.map((c) => c.task)).toEqual(["chat", "chat", "chat", "chat"]);

    expect(await countAppointments(clinic.practiceId)).toBe(1);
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

  it("tells the model a returning caller's name instead of asking again", async () => {
    const clinic = await seedClinic();
    const caller = phone();
    await seedKnownPatient(clinic.staffCtx, {
      name: "Ecaterina Teodorescu",
      phone: caller,
      physicianId: clinic.earlyDocId,
      visitTypeId: clinic.visitTypeId,
    });

    const conversationId = await say(clinic.practiceId, caller, "Bună ziua");
    const silent = scriptedClaude([]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId },
      { runClaudeFn: silent.fn },
    );
    await say(clinic.practiceId, caller, "Aș vrea o programare");

    const script = scriptedClaude([
      () => assistant([text("Bună ziua, doamna Teodorescu?")], "end_turn"),
    ]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId },
      { runClaudeFn: script.fn },
    );

    // The identity is STATED to the model; it never resolves one itself.
    expect(script.calls[0].system).toContain("IDENTITATE: pacient CUNOSCUT — Ecaterina");
    // Booked by staff with no email, so the agent knows to offer to take one.
    expect(script.calls[0].system).toContain("nu are email în fișă");
  });

  it("marks an unrecognised number as unknown rather than staying silent", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Bună ziua",
      "Aș vrea o programare",
    );
    const script = scriptedClaude([
      () => assistant([text("Cum vă numiți, vă rog?")], "end_turn"),
    ]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );
    // Omitting the line would leave the model free to assume a returning
    // patient — which is how a stranger gets greeted by someone else's name.
    expect(script.calls[0].system).toContain("IDENTITATE: pacient NECUNOSCUT");
  });
});

// ---------------------------------------------------------------------------
// Reception-flow audit additions (2026-08-21): the deterministic policy
// gates from spec §3.1/§3.2/§5/§8. Everything here asserts SERVER refusals —
// the scripted model plays the attacker/confused-model role and the test
// proves the code, not the prompt, held the line.
// ---------------------------------------------------------------------------
describe("reception agent — policy gates (reception-flow audit)", () => {
  it("prompts the model to withhold the stored name until the caller states theirs (spec §3.1)", async () => {
    const clinic = await seedClinic();
    const caller = phone();
    await seedKnownPatient(clinic.staffCtx, {
      name: "Ecaterina Teodorescu",
      phone: caller,
      physicianId: clinic.earlyDocId,
      visitTypeId: clinic.visitTypeId,
    });
    const conversationId = await say(clinic.practiceId, caller, "Bună ziua");
    const silent = scriptedClaude([]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId },
      { runClaudeFn: silent.fn },
    );
    await say(clinic.practiceId, caller, "Aș vrea o programare");
    const script = scriptedClaude([
      () => assistant([text("Îmi puteți spune numele dumneavoastră?")], "end_turn"),
    ]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId },
      { runClaudeFn: script.fn },
    );
    // The phone may be in a family member's hands: the stored name must not
    // be spoken first. The identity still reaches the model (for comparing),
    // with the explicit instruction not to voice it unprompted.
    expect(script.calls[0].system).toContain("NU rosti numele din fișă");
  });

  it("refuses stage_cancellation inside the minHoursBefore window, server-side (spec §5/§6)", async () => {
    const clinic = await seedClinic();
    // Policy window wider than the seeded appointment's +3 days: EVERY
    // change is now "too close" and must be refused regardless of the model.
    await db1
      .update(practices)
      .set({ settings: { minHoursBefore: 168 } })
      .where(eq(practices.id, clinic.practiceId));
    const caller = phone();
    await seedKnownPatient(clinic.staffCtx, {
      name: "Radu Enescu",
      phone: caller,
      physicianId: clinic.earlyDocId,
      visitTypeId: clinic.visitTypeId,
    });
    const conversationId = await say(clinic.practiceId, caller, "Bună ziua");
    const silent = scriptedClaude([]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId },
      { runClaudeFn: silent.fn },
    );
    await say(clinic.practiceId, caller, "Anulați programarea mea, vă rog");

    const script = scriptedClaude([
      (params) => {
        const appt = /appointmentId: ([0-9a-f-]{36})/.exec(String(params.system));
        if (!appt) throw new Error("no appointment in prompt");
        return assistant(
          [toolUse("stage_cancellation", { appointmentId: appt[1] })],
          "tool_use",
        );
      },
      (params) => {
        const result = lastToolResult(params) as FailureResult;
        expect(result.ok).toBe(false);
        expect(errorText(result.error)).toContain("recepție");
        return assistant(
          [text("Modificările atât de aproape se fac cu recepția.")],
          "end_turn",
        );
      },
    ]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId },
      { runClaudeFn: script.fn },
    );
    // Nothing was staged — the refusal happened before any write.
    expect(await countStagedActions(clinic.practiceId)).toBe(0);
  });

  it("refuses a 4th committed write from the same caller within an hour (G10)", async () => {
    const clinic = await seedClinic();
    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Bună ziua",
      "Aș vrea o programare",
    );
    // Three writes already committed this hour by this caller.
    const { hashCaller } = await import("@/features/reception/server/telephony");
    for (let i = 0; i < 3; i++) {
      await db1.insert(stagedAction).values({
        practiceId: clinic.practiceId,
        kind: "booking",
        payload: {},
        summary: "test",
        patientPhoneHash: hashCaller(thread.patient),
        expiresAt: new Date(Date.now() + 30 * 60_000),
        committedAt: new Date(),
      });
    }
    const script = scriptedClaude([
      () =>
        assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: clinic.visitTypeId,
              physicianId: clinic.earlyDocId,
              startsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
              patientName: "Ion Grăbitul",
            }),
          ],
          "tool_use",
        ),
      (params) => {
        const staged = lastToolResult(params) as StagedResult;
        return assistant(
          [toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })],
          "tool_use",
        );
      },
      (params) => {
        const result = lastToolResult(params) as FailureResult;
        expect(result.ok).toBe(false);
        expect(errorText(result.error)).toContain("siguranță");
        return assistant([text("Vă rog să continuați cu recepția.")], "end_turn");
      },
    ]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );
    expect(await countAppointments(clinic.practiceId)).toBe(0);
  });

  it("links a returning patient on a new number only with matching name AND birth year (spec §3.2)", async () => {
    const clinic = await seedClinic();
    const oldPhone = phone();
    const booked = await seedKnownPatient(clinic.staffCtx, {
      name: "Maria Ionescu",
      phone: oldPhone,
      physicianId: clinic.earlyDocId,
      visitTypeId: clinic.visitTypeId,
    });
    void booked;
    // The record must carry a DOB — a record without one is NOT linkable.
    await runWithPracticeContext(clinic.staffCtx, (tx) =>
      tx.execute(sql`
        update tier2.patients set date_of_birth = '1980-05-05'
        where created_by_practice_id = ${clinic.practiceId}
      `),
    );

    const thread = await startDisclosedThread(
      clinic.practiceId,
      "Bună ziua",
      "Am mai fost la dumneavoastră, dar mi-am schimbat numărul",
    );
    const startsAt = (() => {
      const d = new Date(Date.now() + 5 * 86_400_000);
      d.setUTCHours(8, 0, 0, 0); // 11:00 Bucharest — inside 09–17
      return d.toISOString();
    })();

    const script = scriptedClaude([
      // Wrong birth year → ONE generic refusal (no oracle about the number).
      () =>
        assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: clinic.visitTypeId,
              physicianId: clinic.earlyDocId,
              startsAt,
              patientName: "Maria Ionescu",
              previousPhone: oldPhone,
              birthYear: 1979,
            }),
          ],
          "tool_use",
        ),
      (params) => {
        const refused = lastToolResult(params) as FailureResult;
        expect(refused.ok).toBe(false);
        expect(errorText(refused.error)).toContain("Nu am putut confirma");
        // Correct data → verification passes and the booking stages.
        return assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: clinic.visitTypeId,
              physicianId: clinic.earlyDocId,
              startsAt,
              patientName: "Maria Ionescu",
              previousPhone: oldPhone,
              birthYear: 1980,
            }),
          ],
          "tool_use",
        );
      },
      (params) => {
        const staged = lastToolResult(params) as StagedResult;
        return assistant(
          [toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })],
          "tool_use",
        );
      },
      (params) => {
        const committed = lastToolResult(params) as CommitResult;
        expect("ok" in committed && committed.ok).toBe(true);
        return assistant([text("Mulțumim pentru programare, la revedere!")], "end_turn");
      },
    ]);
    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: thread.conversationId },
      { runClaudeFn: script.fn },
    );

    // ONE patient record — linked, not duplicated. Its phone is NOT
    // overwritten (spec #1, D11): the new number waits as a Propunere de
    // modificare from Recepția AI for the cabinet to accept.
    const rows = await runWithPracticeContext(clinic.staffCtx, async (tx) =>
      (await tx.execute(sql`
        select id, phone from tier2.patients where created_by_practice_id = ${clinic.practiceId}
      `)) as unknown as { id: string; phone: string }[],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].phone).toBe(toE164(oldPhone));
    const proposals = await runWithPracticeContext(clinic.staffCtx, async (tx) =>
      (await tx.execute(sql`
        select target, payload from tier2.patient_proposed_update
        where patient_id = ${rows[0].id} and status = 'pending'
      `)) as unknown as { target: string; payload: Record<string, unknown> }[],
    );
    expect(proposals).toEqual([
      { target: "demographics", payload: { source: "reception_ai", phone: toE164(thread.patient) } },
    ]);
    // The appointment is on that record.
    const [appt] = (await db1.execute(sql`
      select patient_ref from tier1.appointments where practice_id = ${clinic.practiceId}
      order by created_at desc limit 1
    `)) as unknown as { patient_ref: string }[];
    expect(appt.patient_ref).toBe(rows[0].id);
  });
});

// ---------------------------------------------------------------------------
// Ticket #14 (spec #1, D8, D2.4, D11): the reception AI through the patients
// module — several patients on one number, an unsure match, a new number.
// ---------------------------------------------------------------------------
describe("reception agent — who the booking is for (#14)", () => {
  const inFiveDays = () => {
    const d = new Date(Date.now() + 5 * 86_400_000);
    d.setUTCHours(8, 0, 0, 0); // 10:00 or 11:00 Bucharest — inside 09–17
    return d.toISOString();
  };

  async function bookAs(clinic: Awaited<ReturnType<typeof seedClinic>>, conversationId: string, patientName: string) {
    const startsAt = inFiveDays();
    const script = scriptedClaude([
      () =>
        assistant(
          [
            toolUse("stage_booking", {
              visitTypeId: clinic.visitTypeId,
              physicianId: clinic.earlyDocId,
              startsAt,
              patientName,
            }),
          ],
          "tool_use",
        ),
      (params) => {
        const staged = lastToolResult(params) as StagedResult;
        return assistant([toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })], "tool_use");
      },
      (params) => {
        expect((lastToolResult(params) as CommitResult).ok).toBe(true);
        return assistant([text("Programarea a fost creată.")], "end_turn");
      },
    ]);
    await runReceptionAgent({ practiceId: clinic.practiceId, conversationId }, { runClaudeFn: script.fn });
    const [appt] = (await db1.execute(sql`
      select patient_ref from tier1.appointments
      where practice_id = ${clinic.practiceId} and starts_at = ${startsAt}
    `)) as unknown as { patient_ref: string }[];
    expect(appt, "the booking was not made").toBeDefined();
    return { system: script.calls[0].system, patientRef: appt.patient_ref };
  }

  const patientsOf = (clinic: Awaited<ReturnType<typeof seedClinic>>) =>
    runWithPracticeContext(clinic.staffCtx, async (tx) =>
      (await tx.execute(sql`
        select id, full_name from tier2.patients where created_by_practice_id = ${clinic.practiceId}
      `)) as unknown as { id: string; full_name: string }[],
    );

  it("several adults on the number: nobody is assumed, the booking goes on the one named", async () => {
    const clinic = await seedClinic();
    const tel = phone();
    for (const [name, daysAhead] of [["Elena Pop", 3], ["Ion Pop", 4]] as const) {
      await seedKnownPatient(clinic.staffCtx, {
        name,
        phone: tel,
        physicianId: clinic.earlyDocId,
        visitTypeId: clinic.visitTypeId,
        daysAhead,
      });
    }
    const thread = await startDisclosedThread(clinic.practiceId, "Bună ziua", "O programare pentru Ion Pop", tel);

    const { system, patientRef } = await bookAs(clinic, thread.conversationId, "Ion Pop");
    expect(system).not.toContain("IDENTITATE: pacient CUNOSCUT");
    expect(system).toContain("IDENTITATE: pe acest număr sunt mai mulți pacienți");
    const ion = (await patientsOf(clinic)).find((p) => p.full_name === "Ion Pop");
    expect(patientRef).toBe(ion?.id);
  });

  it("an unsure match: a new patient, flagged Posibil duplicat, never the other record", async () => {
    const clinic = await seedClinic();
    const tel = phone();
    await seedKnownPatient(clinic.staffCtx, {
      name: "Ion Pop",
      phone: tel,
      physicianId: clinic.earlyDocId,
      visitTypeId: clinic.visitTypeId,
    });
    const thread = await startDisclosedThread(clinic.practiceId, "Bună ziua", "Vreau o programare pentru Ion", tel);

    // A lone first name fits a father and a son alike (D2): only a candidate.
    const { patientRef } = await bookAs(clinic, thread.conversationId, "Ion");
    const patients = await patientsOf(clinic);
    const existing = patients.find((p) => p.full_name === "Ion Pop")!;
    expect(patients).toHaveLength(2);
    expect(patientRef).not.toBe(existing.id);

    const pairs = await runWithPracticeContext(clinic.staffCtx, async (tx) =>
      (await tx.execute(sql`
        select source, reason, status from tier2.patient_duplicates
        where least(patient_a, patient_b) = least(${patientRef}::uuid, ${existing.id}::uuid)
          and greatest(patient_a, patient_b) = greatest(${patientRef}::uuid, ${existing.id}::uuid)
      `)) as unknown as { source: string; reason: string; status: string }[],
    );
    expect(pairs).toEqual([{ source: "system", reason: "unsure-match", status: "open" }]);
  });

  it("a returning claim that fails verification: a new record, flagged against the old number's record", async () => {
    const clinic = await seedClinic();
    const oldPhone = phone();
    await seedKnownPatient(clinic.staffCtx, {
      name: "Maria Ionescu",
      phone: oldPhone,
      physicianId: clinic.earlyDocId,
      visitTypeId: clinic.visitTypeId,
    });
    await runWithPracticeContext(clinic.staffCtx, (tx) =>
      tx.execute(sql`
        update tier2.patients set date_of_birth = '1980-05-05'
        where created_by_practice_id = ${clinic.practiceId}
      `),
    );
    const thread = await startDisclosedThread(clinic.practiceId, "Bună ziua", "Mi-am schimbat numărul");
    const startsAt = inFiveDays();
    const booking = { visitTypeId: clinic.visitTypeId, physicianId: clinic.earlyDocId, startsAt, patientName: "Maria Ionescu" };
    const script = scriptedClaude([
      // A wrong birth year: the one generic refusal.
      () => assistant([toolUse("stage_booking", { ...booking, previousPhone: oldPhone, birthYear: 1979 })], "tool_use"),
      (params) => {
        expect(errorText((lastToolResult(params) as FailureResult).error)).toContain("Nu am putut confirma");
        // As told: book normally, without the old number.
        return assistant([toolUse("stage_booking", booking)], "tool_use");
      },
      (params) => {
        const staged = lastToolResult(params) as StagedResult;
        return assistant([toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })], "tool_use");
      },
      (params) => {
        expect((lastToolResult(params) as CommitResult).ok).toBe(true);
        return assistant([text("Gata.")], "end_turn");
      },
    ]);
    await runReceptionAgent({ practiceId: clinic.practiceId, conversationId: thread.conversationId }, { runClaudeFn: script.fn });

    const patients = await patientsOf(clinic);
    expect(patients).toHaveLength(2);
    // Both records carry the name: the old one and the new one, flagged together.
    const [old, fresh] = patients;
    const pairs = await runWithPracticeContext(clinic.staffCtx, async (tx) =>
      (await tx.execute(sql`
        select source, reason from tier2.patient_duplicates
        where least(patient_a, patient_b) = least(${old.id}::uuid, ${fresh.id}::uuid)
          and greatest(patient_a, patient_b) = greatest(${old.id}::uuid, ${fresh.id}::uuid)
          and status = 'open'
      `)) as unknown as { source: string; reason: string }[],
    );
    expect(pairs).toEqual([{ source: "system", reason: "unsure-match" }]);
  });
});
