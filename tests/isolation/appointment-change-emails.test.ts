import { randomUUID } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { PatientEmail, PatientEmailSender } from "@/features/notifications/server/patient-email";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, patientEmailLog, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #70 (spec #65): when a Programare is moved or cancelled — by the
// Recepție in the calendar, by the Recepția AI on the phone, by the Medic
// through the assistant, or (a cancel) by the Pacient on the Programare's
// page from the e-mail (ticket #71) — the Pacient gets one e-mail: the new time and the
// old one, or the cancellation. The same exceptions as the confirmation:
// nothing for Venit direct or in the reception test cabinet; on the demo they
// reach the one patient sender, whose demo rule decides (ticket #115).
// A move still resets the reminder (as before).
//
// The mailbox is injected where there is a seam (the funnel, the reception
// agent); the two server actions (calendar, assistant) and the page use the
// default sender, swapped here for the same kind of collector.

function collector() {
  const sent: PatientEmail[] = [];
  const send: PatientEmailSender = async (email) => {
    sent.push(email);
    return true;
  };
  return {
    sent,
    send,
    moved: () => sent.filter((e) => e.kind === "appointment_moved"),
    cancelled: () => sent.filter((e) => e.kind === "appointment_cancelled"),
  };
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

const { rescheduleAppointment, cancelAppointment } = await import("@/features/schedule/server/actions");
const { commitProposal } = await import("@/features/assistant/server/confirmActions");
const { bookAppointmentForContext, cancelAppointmentForContext, rescheduleAppointmentForContext } = await import(
  "@/features/schedule/server/appointments"
);
const { createPatientEmailSender } = await import("@/features/notifications/server/patient-email");
const { mintAppointmentKey } = await import("@/features/schedule/server/action-key");
const { cancelAppointmentByKey } = await import("@/features/schedule/server/action-link");
const { handleVoiceUtterance, openVoiceCall } = await import("@/features/reception/server/voiceAgent");

const phone = () => `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

/** A morning a few days out, on the hour, in the future. */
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
      clerkOrgId: `org_change_${suffix}`,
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
  const physicianCtx: PracticeContext = { practiceId: p.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };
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

/** A Programare with an e-mail on the Fișa; its confirmation goes to a throwaway mailbox. */
async function booked(
  c: Cabinet,
  opts: { startsAt: string; email?: string; callerPhone?: string; name?: string; patient?: Record<string, unknown> },
) {
  const email = opts.email ?? `pacient.${randomUUID().slice(0, 6)}@exemplu.ro`;
  const result = await bookAppointmentForContext(
    c.receptionCtx,
    {
      visitTypeId: c.visitTypeId,
      physicianId: c.physicianId,
      startsAt: opts.startsAt,
      patient: { name: opts.name ?? "Maria Popescu", phone: opts.callerPhone ?? phone(), email, ...opts.patient },
      channel: "staff",
    },
    { email: collector().send },
  );
  if (!result.ok) throw new Error(JSON.stringify(result));
  return { appointmentId: result.appointmentId, email };
}

function expectMoved(email: PatientEmail, to: string) {
  expect(email.kind).toBe("appointment_moved");
  expect(email.practiceId).toBe(cabinet.practiceId);
  expect(email.to).toBe(to);
  expect(email.subject).toMatch(/^Programare mutată: .+, ora \d{2}:\d{2}, la Cabinet Cardio Vita$/);
  expect(email.text).toContain("Medic: Dr. Ana Ionescu");
  expect(email.text).toContain("Adresa: Str. Lalelelor 4, București");
  expect(email.text).toMatch(/Ora veche nu mai este valabilă: .+, ora \d{2}:\d{2}/);
}

function expectCancelled(email: PatientEmail, to: string) {
  expect(email.kind).toBe("appointment_cancelled");
  expect(email.practiceId).toBe(cabinet.practiceId);
  expect(email.to).toBe(to);
  expect(email.subject).toMatch(/^Programare anulată: .+, ora \d{2}:\d{2}, la Cabinet Cardio Vita$/);
  expect(email.text).toContain("a fost anulată.");
  expect(email.text).toContain("Medic: Dr. Ana Ionescu");
}

/** Bucharest wall-clock time, as the e-mail writes it. */
const hhmm = (iso: string) =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

describe("the move e-mail (ticket #70)", () => {
  it("calendar: the Recepție moves it; the Pacient gets the new time and the old one, and the reminder is reset", async () => {
    const appt = await booked(cabinet, { startsAt: slot(3) });
    await db1.update(appointments).set({ reminderT24SentAt: new Date() }).where(eq(appointments.id, appt.appointmentId));

    auth.ctx = cabinet.receptionCtx;
    const result = await rescheduleAppointment({ appointmentId: appt.appointmentId, startsAt: slot(4, 10) });
    expect(result).toEqual({ ok: true });

    const sent = defaultMailbox.moved();
    expect(sent).toHaveLength(1);
    expectMoved(sent[0], appt.email);
    expect(sent[0].subject).toContain(`ora ${hhmm(slot(4, 10))}`);
    expect(sent[0].text).toContain(`Ora: ${hhmm(slot(4, 10))}`);
    expect(sent[0].text).toContain(`Ora veche nu mai este valabilă: `);
    expect(sent[0].text).toContain(`, ora ${hhmm(slot(3))}`);

    const [row] = await db1
      .select({ reminderT24SentAt: appointments.reminderT24SentAt })
      .from(appointments)
      .where(eq(appointments.id, appt.appointmentId));
    expect(row.reminderT24SentAt).toBeNull();
  });

  it("assistant: the Medic's confirmed move sends the move e-mail", async () => {
    const appt = await booked(cabinet, { startsAt: slot(5) });
    auth.ctx = cabinet.physicianCtx;
    const result = await commitProposal({
      proposal: { kind: "reschedule", appointmentId: appt.appointmentId, startsAtIso: slot(6, 9) },
    });
    expect(result).toEqual({ ok: true });
    const sent = defaultMailbox.moved();
    expect(sent).toHaveLength(1);
    expectMoved(sent[0], appt.email);
  });

  it("phone (Recepția AI): the «da» moves it and the Pacient gets the move e-mail", async () => {
    const caller = phone();
    const appt = await booked(cabinet, { startsAt: slot(7), callerPhone: caller, name: "Ioana Marin" });
    const mailbox = collector();
    const ctx = { practiceId: cabinet.practiceId, callSid: `CA${randomUUID().replace(/-/g, "")}`, callerPhone: caller };
    await openVoiceCall(ctx);
    const steps: ((params: { messages: Anthropic.MessageParam[] }) => Anthropic.Message)[] = [
      () => message([toolUse("stage_reschedule", { appointmentId: appt.appointmentId, startsAt: slot(8, 11) })], "tool_use"),
      (params) => message([{ type: "text", text: (lastToolResult(params) as { summary: string }).summary }], "end_turn"),
    ];
    let i = 0;
    const runClaudeFn = (async (params: { messages: Anthropic.MessageParam[] }) => steps[i++](params)) as unknown as typeof runClaude;

    await handleVoiceUtterance(ctx, { transcript: "vreau să mut programarea", seq: 1 }, { runClaudeFn, mailbox: mailbox.send });
    expect(mailbox.sent).toHaveLength(0);
    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn, mailbox: mailbox.send });
    expect(done.reply).toContain("Gata, am mutat");
    expect(mailbox.moved()).toHaveLength(1);
    expectMoved(mailbox.moved()[0], appt.email);
    expect(defaultMailbox.sent).toHaveLength(0);
  });

  it("a move that changes nothing, or fails, sends nothing", async () => {
    const mailbox = collector();
    const appt = await booked(cabinet, { startsAt: slot(9) });
    const other = await booked(cabinet, { startsAt: slot(9, 10) });
    // Same time, same Medic: nothing moved.
    expect(
      await rescheduleAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId, startsAt: slot(9) }, { email: mailbox.send }),
    ).toEqual({ ok: true });
    // Onto another Programare: refused.
    const clash = await rescheduleAppointmentForContext(
      cabinet.receptionCtx,
      { appointmentId: appt.appointmentId, startsAt: slot(9, 10) },
      { email: mailbox.send },
    );
    expect(clash.ok).toBe(false);
    expect(mailbox.sent).toHaveLength(0);
    expect(other.appointmentId).toBeTruthy();
  });

  it("a change of Medic at the same time sends nothing", async () => {
    const mailbox = collector();
    const appt = await booked(cabinet, { startsAt: slot(21) });
    const [colleague] = await db1
      .insert(members)
      .values({
        practiceId: cabinet.practiceId,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Mihai Georgescu",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    expect(
      await rescheduleAppointmentForContext(
        cabinet.receptionCtx,
        { appointmentId: appt.appointmentId, startsAt: slot(21), physicianId: colleague.id },
        { email: mailbox.send },
      ),
    ).toEqual({ ok: true });
    const [row] = await db1
      .select({ physicianId: appointments.physicianId })
      .from(appointments)
      .where(eq(appointments.id, appt.appointmentId));
    expect(row.physicianId).toBe(colleague.id);
    expect(mailbox.sent).toHaveLength(0);
  });
});

describe("the cancellation e-mail (ticket #70)", () => {
  it("calendar: the Recepție cancels it; the Pacient gets the cancellation", async () => {
    const appt = await booked(cabinet, { startsAt: slot(10) });
    auth.ctx = cabinet.receptionCtx;
    expect(await cancelAppointment({ appointmentId: appt.appointmentId })).toEqual({ ok: true });
    const sent = defaultMailbox.cancelled();
    expect(sent).toHaveLength(1);
    expectCancelled(sent[0], appt.email);
    expect(sent[0].subject).toContain(`ora ${hhmm(slot(10))}`);
  });

  it("assistant: the Medic's confirmed cancellation sends the cancellation", async () => {
    const appt = await booked(cabinet, { startsAt: slot(11) });
    auth.ctx = cabinet.physicianCtx;
    expect(await commitProposal({ proposal: { kind: "cancellation", appointmentId: appt.appointmentId } })).toEqual({ ok: true });
    const sent = defaultMailbox.cancelled();
    expect(sent).toHaveLength(1);
    expectCancelled(sent[0], appt.email);
  });

  it("phone (Recepția AI): the «da» cancels it and the Pacient gets the cancellation", async () => {
    const caller = phone();
    const appt = await booked(cabinet, { startsAt: slot(12), callerPhone: caller, name: "Vlad Stan" });
    const mailbox = collector();
    const ctx = { practiceId: cabinet.practiceId, callSid: `CA${randomUUID().replace(/-/g, "")}`, callerPhone: caller };
    await openVoiceCall(ctx);
    const steps: ((params: { messages: Anthropic.MessageParam[] }) => Anthropic.Message)[] = [
      () => message([toolUse("stage_cancellation", { appointmentId: appt.appointmentId })], "tool_use"),
      (params) => message([{ type: "text", text: (lastToolResult(params) as { summary: string }).summary }], "end_turn"),
    ];
    let i = 0;
    const runClaudeFn = (async (params: { messages: Anthropic.MessageParam[] }) => steps[i++](params)) as unknown as typeof runClaude;

    await handleVoiceUtterance(ctx, { transcript: "vreau să anulez programarea", seq: 1 }, { runClaudeFn, mailbox: mailbox.send });
    const done = await handleVoiceUtterance(ctx, { transcript: "da", seq: 2 }, { runClaudeFn, mailbox: mailbox.send });
    expect(done.reply).toContain("Gata, am anulat");
    expect(mailbox.cancelled()).toHaveLength(1);
    expectCancelled(mailbox.cancelled()[0], appt.email);
    expect(defaultMailbox.sent).toHaveLength(0);
  });

  it("the Programare's page (/programare/<key>, ticket #71): the Pacient's «Anulez» sends the cancellation", async () => {
    const appt = await booked(cabinet, { startsAt: slot(20) });
    const key = await mintAppointmentKey({ practiceId: cabinet.practiceId, appointmentId: appt.appointmentId });
    if (!key) throw new Error("no key");
    expect(await cancelAppointmentByKey(key)).toEqual({ ok: true });
    const sent = defaultMailbox.cancelled();
    expect(sent).toHaveLength(1);
    expectCancelled(sent[0], appt.email);
    expect(sent[0].subject).toContain(`ora ${hhmm(slot(20))}`);
  });

  it("one cancellation per Programare: cancelling it again sends nothing", async () => {
    const mailbox = collector();
    const appt = await booked(cabinet, { startsAt: slot(13) });
    await cancelAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId }, { email: mailbox.send });
    await cancelAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId }, { email: mailbox.send });
    expect(mailbox.cancelled()).toHaveLength(1);
  });

  it("a Programare whose time has passed: cancelling it still sends the cancellation", async () => {
    const mailbox = collector();
    const appt = await booked(cabinet, { startsAt: slot(14) });
    const past = new Date(Date.now() - 2 * 86_400_000);
    await db1
      .update(appointments)
      .set({ startsAt: past, endsAt: new Date(past.getTime() + 30 * 60_000) })
      .where(eq(appointments.id, appt.appointmentId));
    expect(
      await cancelAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId }, { email: mailbox.send }),
    ).toEqual({ ok: true });
    expect(mailbox.cancelled()).toHaveLength(1);
    expectCancelled(mailbox.cancelled()[0], appt.email);
  });
});

describe("the same exceptions as the confirmation (ticket #70)", () => {
  it("Venit direct (Canal «direct»): neither a move nor a cancellation sends anything", async () => {
    const mailbox = collector();
    const appt = await booked(cabinet, { startsAt: slot(15) });
    await db1.update(appointments).set({ channel: "direct" }).where(eq(appointments.id, appt.appointmentId));
    expect(
      await rescheduleAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId, startsAt: slot(15, 11) }, { email: mailbox.send }),
    ).toEqual({ ok: true });
    expect(
      await cancelAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId }, { email: mailbox.send }),
    ).toEqual({ ok: true });
    expect(mailbox.sent).toHaveLength(0);
  });

  it("on the demo the move and the cancellation still reach the one patient sender (ticket #115)", async () => {
    const mailbox = collector();
    const appt = await booked(cabinet, { startsAt: slot(16) });
    vi.stubEnv("DEMO_MODE", "1");
    await rescheduleAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId, startsAt: slot(16, 11) }, { email: mailbox.send });
    await cancelAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId }, { email: mailbox.send });
    expect(mailbox.sent.map((e) => e.kind)).toEqual(["appointment_moved", "appointment_cancelled"]);
  });

  it("the reception test cabinet sends nothing", async () => {
    const lab = await seedCabinet({ receptionTest: true });
    const mailbox = collector();
    const appt = await booked(lab, { startsAt: slot(3) });
    await rescheduleAppointmentForContext(lab.receptionCtx, { appointmentId: appt.appointmentId, startsAt: slot(3, 11) }, { email: mailbox.send });
    await cancelAppointmentForContext(lab.receptionCtx, { appointmentId: appt.appointmentId }, { email: mailbox.send });
    expect(mailbox.sent).toHaveLength(0);
  });

  it("a Pacient with no e-mail on the Fișa: the change is made, nothing is sent", async () => {
    const mailbox = collector();
    const result = await bookAppointmentForContext(
      cabinet.receptionCtx,
      {
        visitTypeId: cabinet.visitTypeId,
        physicianId: cabinet.physicianId,
        startsAt: slot(17),
        patient: { name: "Gheorghe Fărămail", phone: phone() },
        channel: "phone_ai",
      },
      { email: collector().send },
    );
    if (!result.ok) throw new Error(JSON.stringify(result));
    await rescheduleAppointmentForContext(cabinet.receptionCtx, { appointmentId: result.appointmentId, startsAt: slot(17, 11) }, { email: mailbox.send });
    await cancelAppointmentForContext(cabinet.receptionCtx, { appointmentId: result.appointmentId }, { email: mailbox.send });
    expect(mailbox.sent).toHaveLength(0);
  });
});

describe("delivery (ticket #70)", () => {
  it("a failed send keeps the change and is a 'failed' row in the jurnal, for both kinds", async () => {
    const failing = createPatientEmailSender({
      post: async () => new Response("boom", { status: 500 }),
      apiKey: () => "re_test",
    });
    const before = new Date(Date.now() - 1000);
    const appt = await booked(cabinet, { startsAt: slot(18) });
    expect(
      await rescheduleAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId, startsAt: slot(18, 11) }, { email: failing }),
    ).toEqual({ ok: true });
    expect(
      await cancelAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId }, { email: failing }),
    ).toEqual({ ok: true });

    const [row] = await db1
      .select({ status: appointments.status, startsAt: appointments.startsAt })
      .from(appointments)
      .where(eq(appointments.id, appt.appointmentId));
    expect(row.status).toBe("cancelled");
    expect(row.startsAt.toISOString()).toBe(slot(18, 11));

    const rows = await db1
      .select({ kind: patientEmailLog.kind, outcome: patientEmailLog.outcome, error: patientEmailLog.error, createdAt: patientEmailLog.createdAt })
      .from(patientEmailLog)
      .where(and(eq(patientEmailLog.practiceId, cabinet.practiceId), eq(patientEmailLog.outcome, "failed")));
    const mine = rows.filter((r) => r.createdAt >= before);
    expect(mine.map((r) => r.kind).sort()).toEqual(["appointment_cancelled", "appointment_moved"]);
    expect(mine.every((r) => r.error === "http_500")).toBe(true);
  });

  it("a minor: the e-mails go to the address on the child's Fișa and name the child", async () => {
    const mailbox = collector();
    const appt = await booked(cabinet, {
      startsAt: slot(19),
      email: "elena.pop@exemplu.ro",
      name: "Andrei Pop",
      patient: { dateOfBirth: "2018-03-01", guardian: { name: "Elena Pop", relation: "mamă", phone: phone() } },
    });
    await rescheduleAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId, startsAt: slot(19, 11) }, { email: mailbox.send });
    await cancelAppointmentForContext(cabinet.receptionCtx, { appointmentId: appt.appointmentId }, { email: mailbox.send });
    const [moved] = mailbox.moved();
    const [cancelled] = mailbox.cancelled();
    expect(moved.to).toBe("elena.pop@exemplu.ro");
    expect(moved.subject).toMatch(/^Programare mutată pentru Andrei: /);
    expect(moved.html).toContain("Bună ziua, Elena Pop");
    expect(cancelled.to).toBe("elena.pop@exemplu.ro");
    expect(cancelled.subject).toMatch(/^Programare anulată pentru Andrei: /);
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
