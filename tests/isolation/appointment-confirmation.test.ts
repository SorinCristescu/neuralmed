import { randomUUID } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { PatientEmail, PatientEmailSender } from "@/features/notifications/server/patient-email";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, patientEmailLog, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #69 (spec #65): a Programare made from the calendar, by the Recepția
// AI on the phone or by the Medic through the assistant sends the Pacient ONE
// confirmation e-mail, from the booking funnel. Venit direct and the
// reception test cabinet send nothing; on the demo it reaches the one patient
// sender, whose demo rule decides (ticket #115, demo-appointment-emails.test.ts). A failed send keeps the Programare and
// leaves a 'failed' row in the jurnalul emailurilor.
//
// The mailbox is injected: the funnel and the reception agent take a
// PatientEmailSender; the two server actions (calendar, assistant) have no
// such seam, so the default sender is swapped for the same kind of collector.

function collector() {
  const sent: PatientEmail[] = [];
  const send: PatientEmailSender = async (email) => {
    sent.push(email);
    return true;
  };
  return { sent, send, confirmations: () => sent.filter((e) => e.kind === "appointment_confirmation") };
}

const defaultMailbox = collector();
vi.mock("@/features/notifications/server/patient-email", async (orig) => ({
  ...(await orig<typeof import("@/features/notifications/server/patient-email")>()),
  sendPatientEmail: (email: PatientEmail) => defaultMailbox.send(email),
}));

const auth: { ctx: PracticeContext | null } = { ctx: null };
vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => auth.ctx),
}));

const { bookAppointment } = await import("@/features/schedule/server/actions");
const { commitProposal } = await import("@/features/assistant/server/confirmActions");
const {
  bookAppointmentForContext,
  confirmAppointmentForContext,
  rescheduleAppointmentForContext,
} = await import("@/features/schedule/server/appointments");
const { registerDirectArrivalForContext } = await import("@/features/schedule/server/direct-arrival");
const { createPatientEmailSender } = await import("@/features/notifications/server/patient-email");
const { handleVoiceUtterance, openVoiceCall } = await import("@/features/reception/server/voiceAgent");

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

/** A weekday morning a few days out, on the hour, in the future. */
function slot(daysAhead: number, hourUtc = 8): string {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return d.toISOString();
}

async function seedCabinet(settings: Record<string, unknown> = {}) {
  const suffix = randomUUID().slice(0, 12);
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_confirm_${suffix}`,
      name: "Cabinet Cardio Vita",
      specialty: "cardiologie",
      addressLine: "Str. Lalelelor 4",
      city: "București",
      contactPhone: "+40 21 300 1000",
      settings,
    })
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
      startTime: "08:00",
      endTime: "18:00",
    });
  }
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30 })
    .returning({ id: visitTypes.id });
  const [receptionist] = await db1
    .insert(members)
    .values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "receptionist",
      displayName: "Recepția Vita",
    })
    .returning({ id: members.id });
  const physicianCtx: PracticeContext = {
    practiceId: p.id,
    memberId: doc.id,
    isAdmin: false,
    clinicalRole: "physician",
  };
  const receptionCtx: PracticeContext = {
    practiceId: p.id,
    memberId: receptionist.id,
    isAdmin: false,
    clinicalRole: "receptionist",
  };
  return { practiceId: p.id, physicianId: doc.id, visitTypeId: vt.id, physicianCtx, receptionCtx };
}

type Cabinet = Awaited<ReturnType<typeof seedCabinet>>;
let cabinet: Cabinet;

beforeAll(async () => {
  cabinet = await seedCabinet();
});

afterEach(() => {
  defaultMailbox.sent.length = 0;
  vi.unstubAllEnvs();
  auth.ctx = null;
});

function expectConfirmation(email: PatientEmail, to: string) {
  expect(email.kind).toBe("appointment_confirmation");
  expect(email.practiceId).toBe(cabinet.practiceId);
  expect(email.to).toBe(to);
  expect(email.subject).toMatch(/^Programare confirmată: .+, ora \d{2}:\d{2}, la Cabinet Cardio Vita$/);
  expect(email.text).toContain("Medic: Dr. Ana Ionescu");
  expect(email.text).toContain("Tipul vizitei: Consultație cardiologie");
  expect(email.text).toContain("Adresa: Str. Lalelelor 4, București");
  expect(email.html).toContain("Dr. Ana Ionescu");
}

describe("the confirmation e-mail, from every Canal (ticket #69)", () => {
  it("calendar (Canal personal): the Recepție books and the Pacient gets one confirmation", async () => {
    auth.ctx = cabinet.receptionCtx;
    const email = `ana.pop.${randomUUID().slice(0, 6)}@exemplu.ro`;
    const result = await bookAppointment({
      visitTypeId: cabinet.visitTypeId,
      physicianId: cabinet.physicianId,
      startsAt: slot(3),
      patient: { firstName: "Ana", familyName: "Pop", phone: phone(), email },
    });
    expect(result.ok).toBe(true);
    const sent = defaultMailbox.confirmations();
    expect(sent).toHaveLength(1);
    expectConfirmation(sent[0], email);
    expect(sent[0].html).toContain("Bună ziua, Ana Pop");
  });

  it("assistant (Canal personal): the Medic's confirmed proposal sends one confirmation", async () => {
    // The patient already has a record with an e-mail; the assistant books on it.
    const email = `dan.radu.${randomUUID().slice(0, 6)}@exemplu.ro`;
    const seeded = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(4),
        patient: { name: "Dan Radu", phone: phone(), email },
        channel: "staff",
      },
      { email: collector().send },
    );
    if (!seeded.ok) throw new Error(JSON.stringify(seeded));

    auth.ctx = cabinet.physicianCtx;
    const result = await commitProposal({
      proposal: {
        kind: "booking",
        visitTypeId: cabinet.visitTypeId,
        startsAtIso: slot(5),
        patientId: seeded.patientId,
        patientName: "Dan Radu",
        patientPhone: "+40700000000",
      },
    });
    expect(result).toEqual({ ok: true });
    const sent = defaultMailbox.confirmations();
    expect(sent).toHaveLength(1);
    expectConfirmation(sent[0], email);
  });

  it("phone (Recepția AI): the «da» books, the Pacient gets one confirmation and hears «primiți confirmarea pe email»", async () => {
    const caller = phone();
    const email = `ioana.marin.${randomUUID().slice(0, 6)}@exemplu.ro`;
    // A returning patient, with an e-mail on the record.
    const known = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(6),
        patient: { name: "Ioana Marin", phone: caller, email },
        channel: "staff",
      },
      { email: collector().send },
    );
    if (!known.ok) throw new Error(JSON.stringify(known));

    const mailbox = collector();
    const ctx = { practiceId: cabinet.practiceId, callSid: `CA${randomUUID().replace(/-/g, "")}`, callerPhone: caller };
    await openVoiceCall(ctx);
    const steps: ((params: { messages: Anthropic.MessageParam[] }) => Anthropic.Message)[] = [
      () => message([toolUse("check_availability", { visitTypeId: cabinet.visitTypeId, from: slot(2, 0), days: 1 })], "tool_use"),
      (params) => {
        const free = (lastToolResult(params) as { slots: { physicianId: string; startsAt: string; visitTypeId: string }[] }).slots[0];
        return message(
          [toolUse("stage_booking", { visitTypeId: free.visitTypeId, physicianId: free.physicianId, startsAt: free.startsAt, patientName: "Ioana Marin" })],
          "tool_use",
        );
      },
      (params) => message([{ type: "text", text: (lastToolResult(params) as { summary: string }).summary }], "end_turn"),
    ];
    let i = 0;
    const runClaudeFn = (async (params: { messages: Anthropic.MessageParam[] }) => steps[i++](params)) as unknown as typeof runClaude;

    const staged = await handleVoiceUtterance(ctx, { transcript: "aș vrea o programare poimâine", seq: 1 }, { runClaudeFn, mailbox: mailbox.send });
    expect(staged.reply).toContain("Confirmați?");
    expect(mailbox.sent).toHaveLength(0);

    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn, mailbox: mailbox.send });
    expect(done.reply).toContain("Primiți confirmarea pe email.");
    expect(done.reply).not.toContain("WhatsApp");
    expect(mailbox.confirmations()).toHaveLength(1);
    expectConfirmation(mailbox.confirmations()[0], email);
    // The injected mailbox took it: nothing reached the default sender.
    expect(defaultMailbox.sent).toHaveLength(0);

    const [appt] = await db1
      .select({ channel: appointments.channel })
      .from(appointments)
      .where(and(eq(appointments.practiceId, cabinet.practiceId), eq(appointments.patientRef, known.patientId), eq(appointments.channel, "phone_ai")));
    expect(appt.channel).toBe("phone_ai");
  });

  it("phone, the model commits: commit_action tells it to say «Primiți confirmarea pe email.»", async () => {
    const caller = phone();
    const email = `vlad.stan.${randomUUID().slice(0, 6)}@exemplu.ro`;
    const known = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(13),
        patient: { name: "Vlad Stan", phone: caller, email },
        channel: "staff",
      },
      { email: collector().send },
    );
    if (!known.ok) throw new Error(JSON.stringify(known));

    const mailbox = collector();
    const ctx = { practiceId: cabinet.practiceId, callSid: `CA${randomUUID().replace(/-/g, "")}`, callerPhone: caller };
    await openVoiceCall(ctx);
    let commitResult: Record<string, unknown> | null = null;
    const steps: ((params: { messages: Anthropic.MessageParam[] }) => Anthropic.Message)[] = [
      () => message([toolUse("check_availability", { visitTypeId: cabinet.visitTypeId, from: slot(2, 0), days: 1 })], "tool_use"),
      (params) => {
        const free = (lastToolResult(params) as { slots: { physicianId: string; startsAt: string; visitTypeId: string }[] }).slots[0];
        return message(
          [toolUse("stage_booking", { visitTypeId: free.visitTypeId, physicianId: free.physicianId, startsAt: free.startsAt, patientName: "Vlad Stan" })],
          "tool_use",
        );
      },
      (params) => {
        const staged = lastToolResult(params) as { stagedId: string };
        return message([toolUse("commit_action", { stagedId: staged.stagedId, patientConfirmed: true })], "tool_use");
      },
      (params) => {
        commitResult = lastToolResult(params) as Record<string, unknown>;
        return message([{ type: "text", text: "Gata, v-am programat. Primiți confirmarea pe email." }], "end_turn");
      },
    ];
    let i = 0;
    const runClaudeFn = (async (params: { messages: Anthropic.MessageParam[] }) => steps[i++](params)) as unknown as typeof runClaude;

    await handleVoiceUtterance(ctx, { transcript: "vreau o programare poimâine, prima oră liberă, da", seq: 1 }, { runClaudeFn, mailbox: mailbox.send });
    expect(commitResult).toMatchObject({ ok: true, kind: "booking", confirmationEmailed: true });
    expect(commitResult!.confirmationEmail).toContain("«Primiți confirmarea pe email.»");
    expect(mailbox.confirmations()).toHaveLength(1);
    expectConfirmation(mailbox.confirmations()[0], email);
  });

  it("Venit direct (Canal «direct»): nothing is sent", async () => {
    const mailbox = collector();
    const result = await registerDirectArrivalForContext(cabinet.receptionCtx, {
      visitTypeId: cabinet.visitTypeId,
      physicianId: cabinet.physicianId,
      patient: { name: "Petre Sosit", phone: phone(), email: "petre.sosit@exemplu.ro" },
    }, { email: mailbox.send });
    expect(result.ok).toBe(true);
    expect(mailbox.sent).toHaveLength(0);
    expect(defaultMailbox.sent).toHaveLength(0);
  });

  it("on the demo the confirmation still reaches the one patient sender (ticket #115)", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    const mailbox = collector();
    const result = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(7),
        patient: { name: "Vizitator Demo", phone: phone(), email: "vizitator@gmail.com" },
        channel: "staff",
      },
      { email: mailbox.send },
    );
    expect(result.ok).toBe(true);
    expect(mailbox.confirmations()).toHaveLength(1);
  });

  it("the reception test cabinet sends nothing", async () => {
    const lab = await seedCabinet({ receptionTest: true });
    const mailbox = collector();
    const result = await bookAppointmentForContext(
      lab.receptionCtx,
      {
        visitTypeId: lab.visitTypeId,
        physicianId: lab.physicianId,
        startsAt: slot(3),
        patient: { name: "Pacient Test", phone: phone(), email: "pacient.test@exemplu.ro" },
        channel: "phone_ai",
      },
      { email: mailbox.send },
    );
    expect(result.ok).toBe(true);
    expect(mailbox.sent).toHaveLength(0);
  });

  it("a failed send keeps the Programare and is a 'failed' row in the jurnal", async () => {
    // The real sender, with Resend answering 500.
    const failing = createPatientEmailSender({
      post: async () => new Response("boom", { status: 500 }),
      apiKey: () => "re_test",
    });
    const before = new Date(Date.now() - 1000);
    const result = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(8),
        patient: { name: "Radu Eșuat", phone: phone(), email: "radu.esuat@exemplu.ro" },
        channel: "staff",
      },
      { email: failing },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.confirmationEmailed).toBe(false);

    const [appt] = await db1
      .select({ status: appointments.status })
      .from(appointments)
      .where(eq(appointments.id, result.appointmentId));
    expect(appt.status).toBe("booked");

    const rows = await db1
      .select({ kind: patientEmailLog.kind, outcome: patientEmailLog.outcome, error: patientEmailLog.error, createdAt: patientEmailLog.createdAt })
      .from(patientEmailLog)
      .where(and(eq(patientEmailLog.practiceId, cabinet.practiceId), eq(patientEmailLog.kind, "appointment_confirmation")));
    const failed = rows.filter((r) => r.outcome === "failed" && r.createdAt >= before);
    expect(failed).toHaveLength(1);
    expect(failed[0].error).toBe("http_500");
  });

  it("Resend hanging does not hold the booking: the Programare stays, no promise is made", async () => {
    const hanging = createPatientEmailSender({
      post: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
      apiKey: () => "re_test",
      timeoutMs: 50,
    });
    const result = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(14),
        patient: { name: "Ana Așteaptă", phone: phone(), email: "ana.asteapta@exemplu.ro" },
        channel: "phone_ai",
      },
      { email: hanging },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.confirmationEmailed).toBe(false);

    const [appt] = await db1
      .select({ status: appointments.status })
      .from(appointments)
      .where(eq(appointments.id, result.appointmentId));
    expect(appt.status).toBe("booked");
  });

  it("a minor: the e-mail goes to the address on the child's Fișa and names the child", async () => {
    const mailbox = collector();
    const result = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(9),
        patient: {
          name: "Andrei Pop",
          phone: phone(),
          email: "elena.pop@exemplu.ro",
          dateOfBirth: "2018-03-01",
          guardian: { name: "Elena Pop", relation: "mamă", phone: phone() },
        },
        channel: "staff",
      },
      { email: mailbox.send },
    );
    expect(result.ok).toBe(true);
    const [email] = mailbox.confirmations();
    expect(email.to).toBe("elena.pop@exemplu.ro");
    expect(email.subject).toMatch(/^Programare confirmată pentru Andrei: /);
    expect(email.html).toContain("Bună ziua, Elena Pop");
  });

  it("one confirmation per Programare: a move or a confirmation sends no second one", async () => {
    const mailbox = collector();
    const result = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(10),
        patient: { name: "Maria Unica", phone: phone(), email: "maria.unica@exemplu.ro" },
        channel: "staff",
      },
      { email: mailbox.send },
    );
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.confirmationEmailed).toBe(true);
    await rescheduleAppointmentForContext(cabinet.receptionCtx, { appointmentId: result.appointmentId, startsAt: slot(11) });
    await confirmAppointmentForContext(cabinet.receptionCtx, { appointmentId: result.appointmentId });
    expect(mailbox.confirmations()).toHaveLength(1);
    expect(defaultMailbox.confirmations()).toHaveLength(0);
  });

  it("a Pacient with no e-mail on the record: the Programare is made, nothing is sent", async () => {
    const mailbox = collector();
    const result = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(12),
        patient: { name: "Gheorghe Fărămail", phone: phone() },
        channel: "phone_ai",
      },
      { email: mailbox.send },
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.confirmationEmailed).toBe(false);
    expect(mailbox.sent).toHaveLength(0);
  });
});

// ---- the scripted model (tests/isolation/reception-agent.test.ts) ----------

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

function toolUse(name: string, input: unknown) {
  return { type: "tool_use", id: `tool_${randomUUID().slice(0, 8)}`, name, input };
}

function lastToolResult(params: { messages: Anthropic.MessageParam[] }): unknown {
  const last = params.messages[params.messages.length - 1];
  if (!Array.isArray(last.content)) throw new Error("no tool results yet");
  const block = last.content.find((b) => typeof b === "object" && b !== null && b.type === "tool_result") as
    | { content?: string }
    | undefined;
  if (!block?.content) throw new Error("missing tool_result content");
  return JSON.parse(block.content);
}
