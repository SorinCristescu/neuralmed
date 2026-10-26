import { randomUUID } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { PatientEmail, PatientEmailSender } from "@/features/notifications/server/patient-email";
import { FORM_ASK_EMAIL_RO } from "@/features/reception/formStep";
import { CONFIRMATION_EMAILED_RO, EMAIL_TO_CONFIRM_RO } from "@/features/reception/server/agent";
import { closeVoiceCall, handleVoiceUtterance, openVoiceCall } from "@/features/reception/server/voiceAgent";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import { listOpenTasksForContext, resolveTaskForContext } from "@/features/tasks/server/tasks";
import type { runClaude, RunClaudeParams } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #76 (spec #65, 1.9): at a phone booking the Recepția AI asks the
// Pacient's email and spells it back. stage_booking takes the email; the
// booking records it on a Fișă it creates, never on an existing one. When the
// Fișă has none once the call can no longer take it (the new-patient form step
// asks again), the Programare is made anyway and Recepția gets the task
// «Lipsește emailul» (source missing_email), which a receptionist sees and
// resolves (0118).
//
// Voice harness + simulated model: the model's turns are scripted, the
// calendar, the patient records and the tasks are the real database.

function collector() {
  const sent: PatientEmail[] = [];
  const send: PatientEmailSender = async (email) => {
    sent.push(email);
    return true;
  };
  return { sent, send, confirmations: () => sent.filter((e) => e.kind === "appointment_confirmation") };
}

function message(content: unknown[], stopReason: "end_turn" | "tool_use"): Anthropic.Message {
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

const toolUse = (name: string, input: unknown) => ({ type: "tool_use", id: `tool_${randomUUID().slice(0, 8)}`, name, input });

function lastToolResult(params: RunClaudeParams): unknown {
  const last = params.messages[params.messages.length - 1];
  if (!Array.isArray(last.content)) throw new Error("no tool results yet");
  const block = last.content.find((b) => typeof b === "object" && b !== null && b.type === "tool_result") as
    | { content?: string }
    | undefined;
  if (!block?.content) throw new Error("missing tool_result content");
  return JSON.parse(block.content);
}

type Step = (params: RunClaudeParams) => Anthropic.Message;

function scripted(steps: Step[]) {
  const calls: RunClaudeParams[] = [];
  let i = 0;
  const fn = (async (params: RunClaudeParams) => {
    calls.push(params);
    if (i >= steps.length) throw new Error("script exhausted");
    return steps[i++](params);
  }) as unknown as typeof runClaude;
  return { fn, calls };
}

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

/** A morning a few days out, on the hour. */
function slot(daysAhead: number, hourUtc = 8): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.toISOString();
}

type Cabinet = {
  practiceId: string;
  physicianId: string;
  visitTypeId: string;
  reception: PracticeContext;
  physician: PracticeContext;
};

let cabinet: Cabinet;

beforeAll(async () => {
  const suffix = randomUUID().slice(0, 12);
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_ai_email_${suffix}`, name: "Cabinet Email Vocal", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Ana Ionescu",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({
      practiceId: p.id,
      memberId: doc.id,
      weekday,
      startTime: "06:00",
      endTime: "18:00",
    });
  }
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  const [rec] = await db1
    .insert(members)
    .values({ practiceId: p.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "receptionist", displayName: "Recepție" })
    .returning({ id: members.id });
  cabinet = {
    practiceId: p.id,
    physicianId: doc.id,
    visitTypeId: vt.id,
    reception: { practiceId: p.id, memberId: rec.id, isAdmin: false, clinicalRole: "receptionist" },
    physician: { practiceId: p.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" },
  };
});

const call = (callerPhone: string) => ({
  practiceId: cabinet.practiceId,
  callSid: `CA${randomUUID().replace(/-/g, "")}`,
  callerPhone,
});

/**
 * The model checks the day and stages the booking (with whatever extra
 * fields `booking` adds), then reads the summary back. The caller's "da"
 * commits it in code.
 */
function stagingModel(daysAhead: number, patientName: string, booking: Record<string, unknown> = {}) {
  const stageResults: unknown[] = [];
  const model = scripted([
    () =>
      message([toolUse("check_availability", { visitTypeId: cabinet.visitTypeId, from: slot(daysAhead, 0), days: 1 })], "tool_use"),
    (params) => {
      const free = (lastToolResult(params) as { slots: { physicianId: string; startsAt: string; visitTypeId: string }[] }).slots[0];
      return message(
        [toolUse("stage_booking", { visitTypeId: free.visitTypeId, physicianId: free.physicianId, startsAt: free.startsAt, patientName, ...booking })],
        "tool_use",
      );
    },
    (params) => {
      const result = lastToolResult(params) as { summary?: string; error?: string };
      stageResults.push(result);
      return message([{ type: "text", text: result.summary ?? "Adresa nu pare corectă. Mi-o spuneți din nou?" }], "end_turn");
    },
  ]);
  return { ...model, stageResults };
}

async function patientOnPhone(callerPhone: string) {
  return runWithPracticeContext(cabinet.reception, async (tx) =>
    (await tx.execute(sql`
      select id, full_name, email from tier2.patients
      where phone = ${callerPhone}
      order by created_at
    `)) as unknown as { id: string; full_name: string; email: string | null }[],
  );
}

/** A Fișă on the caller's number with no appointment yet (registered at the desk, or imported). */
async function fisaOnPhone(callerPhone: string, name: string, noEmailReason: string | null = null): Promise<string> {
  const id = randomUUID();
  await runWithPracticeContext(cabinet.reception, async (tx) => {
    await tx.execute(sql`
      insert into tier2.patients (id, full_name, phone, no_email_reason, created_by_practice_id)
      values (${id}, ${name}, ${callerPhone}, ${noEmailReason}, ${cabinet.practiceId})
    `);
    await tx.execute(sql`
      insert into tier2.practice_patient (practice_id, patient_id) values (${cabinet.practiceId}, ${id})
    `);
  });
  return id;
}

const missingEmailTasks = (ctx: PracticeContext) =>
  listOpenTasksForContext(ctx).then((tasks) => tasks.filter((t) => t.source === "missing_email"));

describe("Recepția AI asks the email on the phone (ticket #76)", () => {
  it("the prompt asks the email at the booking, spelled back letter by letter", async () => {
    const caller = phone();
    const ctx = call(caller);
    await openVoiceCall(ctx);
    const model = scripted([() => message([{ type: "text", text: "Sigur. Pe ce nume faceți programarea?" }], "end_turn")]);
    await handleVoiceUtterance(ctx, { transcript: "aș vrea o programare", seq: 1 }, { runClaudeFn: model.fn, mailbox: collector().send });

    const system = String(model.calls[0].system);
    expect(system).not.toContain("NU cere adresa de email în timpul programării");
    expect(system).toContain("literă cu literă");
    // The tool the prompt points at takes the address.
    const stage = model.calls[0].tools?.find((t) => t.name === "stage_booking") as Anthropic.Tool | undefined;
    expect(Object.keys((stage?.input_schema as { properties: Record<string, unknown> }).properties)).toContain("email");
  });

  it("a new caller's email goes with the booking onto the Fișă, and the confirmation goes there", async () => {
    const caller = phone();
    const ctx = call(caller);
    const mailbox = collector();
    await openVoiceCall(ctx);
    const model = stagingModel(2, "Ioana Marin", { email: "Ioana.Marin@Exemplu.ro" });

    const staged = await handleVoiceUtterance(ctx, { transcript: "o programare poimâine, emailul e ioana punct marin", seq: 1 }, { runClaudeFn: model.fn, mailbox: mailbox.send });
    expect(staged.reply).toContain("Confirmați?");
    // Staging writes nothing: no patient yet.
    expect(await patientOnPhone(caller)).toHaveLength(0);

    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn: model.fn, mailbox: mailbox.send });
    expect(done.reply).toContain(CONFIRMATION_EMAILED_RO);
    expect(done.reply).not.toContain(EMAIL_TO_CONFIRM_RO);
    // The form step does not ask the address again: the link goes there.
    expect(done.reply).not.toContain("Îmi spuneți adresa de email?");
    expect(done.reply).toContain("Vă trimitem linkul către formular pe email.");

    const [patient] = await patientOnPhone(caller);
    expect(patient.email).toBe("ioana.marin@exemplu.ro");
    expect(mailbox.confirmations()).toHaveLength(1);
    expect(mailbox.confirmations()[0].to).toBe("ioana.marin@exemplu.ro");
    expect(await missingEmailTasks(cabinet.reception)).toEqual([]);
  });

  it("no email: the Programare is made anyway and Recepția gets «Lipsește emailul»", async () => {
    const caller = phone();
    const ctx = call(caller);
    const mailbox = collector();
    await openVoiceCall(ctx);
    const model = stagingModel(3, "Radu Pavel");
    await handleVoiceUtterance(ctx, { transcript: "o programare, nu am email", seq: 1 }, { runClaudeFn: model.fn, mailbox: mailbox.send });
    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn: model.fn, mailbox: mailbox.send });
    expect(done.reply).toContain("Gata");
    // The form step still asks for it, as a fallback: no task while it can.
    expect(done.reply).toContain(FORM_ASK_EMAIL_RO);
    expect(mailbox.confirmations()).toHaveLength(0);
    const [created] = await patientOnPhone(caller);
    expect((await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === created.id)).toEqual([]);
    const noEmail = await handleVoiceUtterance(ctx, { transcript: "nu", seq: 3 }, { runClaudeFn: model.fn, mailbox: mailbox.send });
    expect(noEmail.reply).toContain("se completează la cabinet");

    const [patient] = await patientOnPhone(caller);
    expect(patient.email).toBeNull();
    const appts = (await db1.execute(sql`
      select id from tier1.appointments where practice_id = ${cabinet.practiceId} and patient_ref = ${patient.id}
    `)) as unknown as { id: string }[];
    expect(appts).toHaveLength(1);

    // Recepția sees it, with who to call; the Medic does not.
    const tasks = (await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === patient.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].assigneeRole).toBe("assistant");
    expect(tasks[0].detail).toMatchObject({
      patientId: patient.id,
      patientName: "Radu Pavel",
      patientPhone: caller,
      appointmentId: appts[0].id,
      channel: "voice",
    });
    expect((await missingEmailTasks(cabinet.physician)).filter((t) => t.detail.patientId === patient.id)).toEqual([]);

    // A second booking without the email (no form step now) does not ask twice.
    const again = call(caller);
    await openVoiceCall(again);
    const second = stagingModel(5, "Radu Pavel");
    await handleVoiceUtterance(again, { transcript: "încă o programare", seq: 1 }, { runClaudeFn: second.fn, mailbox: mailbox.send });
    await handleVoiceUtterance(again, { transcript: "da", seq: 2 }, { runClaudeFn: second.fn, mailbox: mailbox.send });
    expect((await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === patient.id)).toHaveLength(1);

    // Recepția resolves it.
    expect(await resolveTaskForContext(cabinet.reception, { taskId: tasks[0].id, resolution: "done" })).toEqual({ ok: true });
    expect((await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === patient.id)).toEqual([]);
  });

  it("a known caller without an email keeps none on the Fișă and gets one «Lipsește emailul»", async () => {
    const caller = phone();
    const known = await bookAppointmentForContext(
      cabinet.reception,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(9),
        patient: { name: "Elena Dobre", phone: caller },
        channel: "staff",
      },
      { email: collector().send },
    );
    if (!known.ok) throw new Error(JSON.stringify(known));

    const ctx = call(caller);
    await openVoiceCall(ctx);
    const model = stagingModel(4, "Elena Dobre", { email: "elena.dobre@exemplu.ro" });
    await handleVoiceUtterance(ctx, { transcript: "o programare", seq: 1 }, { runClaudeFn: model.fn, mailbox: collector().send });
    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn: model.fn, mailbox: collector().send });
    // Not recorded, so no confirmation is promised on it: Recepția confirms it.
    expect(done.reply).toContain(EMAIL_TO_CONFIRM_RO);
    expect(done.reply).not.toContain(CONFIRMATION_EMAILED_RO);
    expect(String(model.calls[0].system)).not.toContain("Pe ea vă trimitem confirmarea");

    const patients = await patientOnPhone(caller);
    expect(patients).toHaveLength(1);
    // The AI writes nothing on a Fișă it did not create: Recepția confirms the address.
    expect(patients[0].email).toBeNull();
    const open = async () =>
      (await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === patients[0].id);
    expect(await open()).toHaveLength(1);
    // Recepția confirms the address read back on the phone instead of asking again.
    expect((await open())[0].detail).toMatchObject({
      dictatedEmail: "elena.dobre@exemplu.ro",
      reason: "Adresa dictată la telefon nu e confirmată: confirmați-o cu pacientul",
    });

    // Another address said on a later call changes nothing, and asks Recepția once.
    const later = call(caller);
    await openVoiceCall(later);
    const other = stagingModel(6, "Elena Dobre", { email: "alta.adresa@exemplu.ro" });
    await handleVoiceUtterance(later, { transcript: "o programare", seq: 1 }, { runClaudeFn: other.fn, mailbox: collector().send });
    await handleVoiceUtterance(later, { transcript: "da", seq: 2 }, { runClaudeFn: other.fn, mailbox: collector().send });
    expect((await patientOnPhone(caller))[0].email).toBeNull();
    expect(await open()).toHaveLength(1);
  });

  it("a Fișă found, not created, gets no address from the form step either: it goes to Recepția", async () => {
    const caller = phone();
    const id = await fisaOnPhone(caller, "Victor Neagu");
    const ctx = call(caller);
    await openVoiceCall(ctx);
    const model = stagingModel(11, "Victor Neagu", { email: "victor.neagu@exemplu.ro" });
    await handleVoiceUtterance(ctx, { transcript: "o programare", seq: 1 }, { runClaudeFn: model.fn, mailbox: collector().send });
    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn: model.fn, mailbox: collector().send });

    // His first visit here, but the Fișă existed: the step does not ask the
    // address, and Recepția confirms the one he dictated.
    expect(done.reply).not.toContain(FORM_ASK_EMAIL_RO);
    expect(done.reply).toContain("se completează la cabinet");
    expect(done.reply).toContain(EMAIL_TO_CONFIRM_RO);
    const patients = await patientOnPhone(caller);
    expect(patients.map((p) => p.id)).toEqual([id]);
    expect(patients[0].email).toBeNull();
    const tasks = (await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].detail).toMatchObject({ dictatedEmail: "victor.neagu@exemplu.ro" });
  });

  it("an address dictated on a later call is added to the open task that has none", async () => {
    const caller = phone();
    const id = await fisaOnPhone(caller, "Sorin Vlad");
    const open = async () => (await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === id);

    const first = call(caller);
    await openVoiceCall(first);
    const without = stagingModel(13, "Sorin Vlad");
    await handleVoiceUtterance(first, { transcript: "o programare, nu am email", seq: 1 }, { runClaudeFn: without.fn, mailbox: collector().send });
    await handleVoiceUtterance(first, { transcript: "da", seq: 2 }, { runClaudeFn: without.fn, mailbox: collector().send });
    const before = await open();
    expect(before).toHaveLength(1);
    expect(before[0].detail.dictatedEmail).toBeUndefined();

    const second = call(caller);
    await openVoiceCall(second);
    const dictated = stagingModel(14, "Sorin Vlad", { email: "sorin.vlad@exemplu.ro" });
    await handleVoiceUtterance(second, { transcript: "o programare", seq: 1 }, { runClaudeFn: dictated.fn, mailbox: collector().send });
    const done = await handleVoiceUtterance(second, { transcript: "da", seq: 2 }, { runClaudeFn: dictated.fn, mailbox: collector().send });
    expect(done.reply).toContain(EMAIL_TO_CONFIRM_RO);

    // Still the one open task, now carrying the address for Recepția to confirm.
    const after = await open();
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(before[0].id);
    expect(after[0].detail).toMatchObject({
      dictatedEmail: "sorin.vlad@exemplu.ro",
      reason: "Adresa dictată la telefon nu e confirmată: confirmați-o cu pacientul",
    });
    expect((await patientOnPhone(caller))[0].email).toBeNull();
  });

  it("a Fișă marked «Fără email» still sends a dictated address to Recepția", async () => {
    const caller = phone();
    const id = await fisaOnPhone(caller, "Ileana Matei", "Nu are");
    const ctx = call(caller);
    await openVoiceCall(ctx);
    const model = stagingModel(12, "Ileana Matei", { email: "ileana.matei@exemplu.ro" });
    await handleVoiceUtterance(ctx, { transcript: "o programare", seq: 1 }, { runClaudeFn: model.fn, mailbox: collector().send });
    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn: model.fn, mailbox: collector().send });
    expect(done.reply).toContain(EMAIL_TO_CONFIRM_RO);

    expect((await patientOnPhone(caller))[0].email).toBeNull();
    const tasks = (await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].detail).toMatchObject({ dictatedEmail: "ileana.matei@exemplu.ro" });
  });

  it("a new caller without an email at the booking who gives one at the form step leaves no task", async () => {
    const caller = phone();
    const ctx = call(caller);
    const mailbox = collector();
    await openVoiceCall(ctx);
    const model = stagingModel(8, "Dan Ilie");
    await handleVoiceUtterance(ctx, { transcript: "o programare, nu știu emailul acum", seq: 1 }, { runClaudeFn: model.fn, mailbox: mailbox.send });
    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn: model.fn, mailbox: mailbox.send });
    expect(done.reply).toContain(FORM_ASK_EMAIL_RO);

    const formModel = scripted([
      () => message([toolUse("set_form_delivery", { channel: "email", email: "dan.ilie@exemplu.ro" })], "tool_use"),
      (params) => message([{ type: "text", text: (lastToolResult(params) as { say: string }).say }], "end_turn"),
    ]);
    const given = await handleVoiceUtterance(ctx, { transcript: "dan punct ilie a rond exemplu punct ro", seq: 3 }, { runClaudeFn: formModel.fn, mailbox: mailbox.send });
    expect(given.reply).toContain("Vă trimitem linkul către formular pe email.");
    await closeVoiceCall(ctx);

    const [patient] = await patientOnPhone(caller);
    expect(patient.email).toBe("dan.ilie@exemplu.ro");
    expect((await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === patient.id)).toEqual([]);
  });

  it("a call that hangs up while the form step asks leaves Recepția «Lipsește emailul»", async () => {
    const caller = phone();
    const ctx = call(caller);
    await openVoiceCall(ctx);
    const model = stagingModel(10, "Ana Lupu");
    await handleVoiceUtterance(ctx, { transcript: "o programare", seq: 1 }, { runClaudeFn: model.fn, mailbox: collector().send });
    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn: model.fn, mailbox: collector().send });
    expect(done.reply).toContain(FORM_ASK_EMAIL_RO);
    const [patient] = await patientOnPhone(caller);
    expect((await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === patient.id)).toEqual([]);

    await closeVoiceCall(ctx);
    expect((await missingEmailTasks(cabinet.reception)).filter((t) => t.detail.patientId === patient.id)).toHaveLength(1);
  });

  it("an address that is not one is refused back to the model, and nothing is staged", async () => {
    const caller = phone();
    const ctx = call(caller);
    await openVoiceCall(ctx);
    const model = stagingModel(7, "Mihai Stoica", { email: "mihai punct stoica la gmail" });
    const turn = await handleVoiceUtterance(ctx, { transcript: "o programare", seq: 1 }, { runClaudeFn: model.fn, mailbox: collector().send });

    expect(model.stageResults[0]).toMatchObject({ ok: false });
    expect(String((model.stageResults[0] as { error: string }).error)).toMatch(/email/i);
    expect(turn.reply).not.toContain("Confirmați?");
    const staged = (await db1.execute(sql`
      select id from tier1.staged_action where practice_id = ${cabinet.practiceId} and created_at > now() - interval '1 minute'
        and payload->>'patientName' = 'Mihai Stoica'
    `)) as unknown as unknown[];
    expect(staged).toHaveLength(0);
  });
});
