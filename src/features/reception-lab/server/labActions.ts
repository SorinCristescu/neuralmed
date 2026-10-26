"use server";

import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import {
  KNOWN_LAB_NAME,
  KNOWN_LAB_PHONE,
  isLabCall,
  isLabPhone,
  knownPatientSlots,
  newLabCall,
  type LabCall,
} from "@/features/reception-lab/lab";
import {
  bookAppointmentForContext,
  listCalendarDataForContext,
} from "@/features/schedule/server/appointments";
import { systemPracticeContext } from "@/lib/auth/context";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import {
  isReceptionTestSettings,
  receptionTestPracticeId,
} from "@/features/reception-lab/testCabinet";
import {
  buildAgentSystemPrompt,
  receptionToolCatalog,
} from "@/features/reception/server/agent";
import type { ReceptionTraceEvent } from "@/features/reception/server/trace";

import {
  closeVoiceCall,
  handleVoiceUtterance,
  openVoiceCall,
} from "@/features/reception/server/voiceAgent";
import { renderOpeningLine, resolveReceptionConfig } from "@/features/reception/config/defaults";
import { readReceptionConfig } from "@/features/reception/config/store";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, practices, receptionSession, stagedAction, visitTypes, members } from "@/lib/db/tier1/schema";
import { synthesizeMp3 } from "@/lib/messaging/tts";
import { fillerForTurn } from "@/lib/voice/filler-ro";
import { speakableRo } from "@/lib/voice/speakable";

// Platform → Configurare recepție: a TEXT session with the phone receptionist
// on exactly the voice code path (openVoiceCall → handleVoiceUtterance →
// closeVoiceCall, voice prompt, tools, guardrails, speakable output), against
// the dedicated Cabinet Test Recepție only. The practice is never taken from
// the browser: it is RECEPTION_TEST_PRACTICE_ID, re-checked for the
// receptionTest marker on every call. testMode keeps WhatsApp and analytics
// off; bookings land in the test cabinet's calendar.

type Fail = { ok: false; message: string };
const FORBIDDEN: Fail = { ok: false, message: "Acces doar pentru administratorii platformei." };
const NO_CABINET: Fail = {
  ok: false,
  message:
    "Cabinetul de test nu este configurat (RECEPTION_TEST_PRACTICE_ID). Rulați scripts/create-reception-test-cabinet.ts.",
};
const INVALID: Fail = { ok: false, message: "Date invalide." };

async function requireReception(): Promise<string | null> {
  const ctx = await getPlatformContext();
  return ctx && platformCaps(ctx).reception ? ctx.clerkUserId : null;
}

async function testPracticeId(): Promise<string | null> {
  const id = receptionTestPracticeId();
  if (!id) return null;
  const [row] = await db1
    .select({ settings: practices.settings })
    .from(practices)
    .where(eq(practices.id, id))
    .limit(1);
  return row && isReceptionTestSettings(row.settings) ? id : null;
}

export type LabStart = { ok: true; call: LabCall; opening: string; spoken: string } | Fail;

export type LabSource = "draft" | "active";
const sourceSchema = z.enum(["draft", "active"]);

export async function labStart(
  input: { source: LabSource; known?: boolean; samePhone?: string } = { source: "active" },
): Promise<LabStart> {
  if (!(await requireReception())) return FORBIDDEN;
  const source = sourceSchema.safeParse(input?.source);
  if (!source.success) return INVALID;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  let call = newLabCall();
  if (input.known === true) {
    const ready = await prepareKnownPatient(practiceId);
    if (!ready.ok) return ready;
    call = { callSid: call.callSid, phone: KNOWN_LAB_PHONE };
  } else if (input.samePhone !== undefined) {
    // "Același număr": a new call from the previous lab call's number, so the
    // receptionist finds the record and appointments that call created —
    // book, then call again to move or cancel. Lab range only.
    if (!isLabPhone(input.samePhone)) return INVALID;
    call = { callSid: call.callSid, phone: input.samePhone };
  }
  const config = await readReceptionConfig(source.data);
  const opened = await openVoiceCall({ practiceId, callSid: call.callSid, callerPhone: call.phone }, { config });
  if (!opened) return { ok: false, message: "Apelul de test nu a putut porni." };
  return { ok: true, call, opening: opened.opening, spoken: speakableRo(opened.opening) };
}

const sayInput = z.object({
  call: z.object({ callSid: z.string(), phone: z.string() }),
  seq: z.number().int().min(1).max(500),
  text: z.string().trim().min(1).max(1000),
  lastReply: z.string().max(4000).nullable(),
  source: z.enum(["draft", "active"]).default("active"),
});

export type LabTurn =
  | {
      ok: true;
      reply: string | null;
      spoken: string | null;
      urgent: boolean;
      filler: string | null;
      ms: number;
      events: ReceptionTraceEvent[];
      /** After this line the call hangs up, or is handed to a person. */
      action: { type: "hangup" } | { type: "transfer"; to: string; summary: string } | null;
    }
  | Fail;

export async function labSay(input: z.infer<typeof sayInput>): Promise<LabTurn> {
  if (!(await requireReception())) return FORBIDDEN;
  const parsed = sayInput.safeParse(input);
  if (!parsed.success || !isLabCall(parsed.data.call)) return INVALID;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  const { call, seq, text, lastReply, source } = parsed.data;
  const config = await readReceptionConfig(source);

  const events: ReceptionTraceEvent[] = [];
  const started = Date.now();
  const result = await handleVoiceUtterance(
    { practiceId, callSid: call.callSid, callerPhone: call.phone },
    { transcript: text, seq },
    { trace: (e) => events.push(e), testMode: true, config },
  );
  return {
    ok: true,
    reply: result.reply,
    spoken: result.reply ? speakableRo(result.reply) : null,
    urgent: result.urgent,
    // What the relay would say BEFORE this turn's answer (filler-ro.ts).
    filler: fillerForTurn({ transcript: text, lastReply }),
    ms: Date.now() - started,
    events,
    action: result.action ?? null,
  };
}

// The lab's stand-in for a transfer nobody answered: the caller comes back to
// the receptionist on the same call (resume — no new greeting, an offer to
// take a message). Nobody is dialled in the lab.
export async function labResumeAfterTransfer(input: {
  call: LabCall;
  source: LabSource;
}): Promise<{ ok: true; opening: string; spoken: string } | Fail> {
  if (!(await requireReception())) return FORBIDDEN;
  if (!isLabCall(input.call)) return INVALID;
  const source = sourceSchema.safeParse(input.source);
  if (!source.success) return INVALID;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  const config = await readReceptionConfig(source.data);
  const opened = await openVoiceCall(
    { practiceId, callSid: input.call.callSid, callerPhone: input.call.phone },
    { config, resume: true },
  );
  if (!opened) return { ok: false, message: "Apelul nu a putut fi reluat." };
  return { ok: true, opening: opened.opening, spoken: speakableRo(opened.opening) };
}

export async function labEnd(input: { call: LabCall }): Promise<{ ok: true } | Fail> {
  if (!(await requireReception())) return FORBIDDEN;
  if (!isLabCall(input.call)) return INVALID;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  await closeVoiceCall({ practiceId, callSid: input.call.callSid, callerPhone: input.call.phone });
  return { ok: true };
}

// "Ascultă": the reply spoken with the phone's TTS model (Flash v2.5) and the
// test cabinet's voice, as an mp3 the browser can play. Capped per staffer.
const SPEAK_PER_HOUR = 60;
const speakLog = new Map<string, number[]>();

export async function labSpeak(input: { text: string }): Promise<{ ok: true; audio: string } | Fail> {
  const userId = await requireReception();
  if (!userId) return FORBIDDEN;
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text || text.length > 1000) return INVALID;
  const now = Date.now();
  const recent = (speakLog.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= SPEAK_PER_HOUR) {
    return { ok: false, message: "Prea multe redări într-o oră. Reîncercați mai târziu." };
  }
  speakLog.set(userId, [...recent, now]);
  try {
    const mp3 = await synthesizeMp3(speakableRo(text), {
      modelId: process.env.ELEVENLABS_TTS_MODEL_REALTIME ?? "eleven_flash_v2_5",
    });
    return { ok: true, audio: mp3.toString("base64") };
  } catch {
    return { ok: false, message: "Vocea nu a putut fi generată acum." };
  }
}

export type LabPrompt =
  | {
      ok: true;
      opening: string;
      system: string;
      tools: { name: string; description: string }[];
    }
  | Fail;

// What the model sees on a call to the test cabinet from a new number: the
// spoken opening line, the full system prompt of the first turn, and the tool
// descriptions. Rendered by the same function the real turn uses.
export async function labPrompt(input: { source: LabSource } = { source: "active" }): Promise<LabPrompt> {
  if (!(await requireReception())) return FORBIDDEN;
  const source = sourceSchema.safeParse(input?.source);
  if (!source.success) return INVALID;
  const config = resolveReceptionConfig(await readReceptionConfig(source.data));
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  const [practice] = await db1
    .select({ name: practices.name })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  if (!practice) return NO_CABINET;
  const system = await buildAgentSystemPrompt({
    practiceId,
    practiceName: practice.name,
    patientPhone: newLabCall().phone,
    systemExtra: config.voiceAddendum,
    voice: true,
    pending: null,
    template: config.basePrompt,
  });
  return {
    ok: true,
    opening: renderOpeningLine(config, practice.name),
    system,
    tools: receptionToolCatalog(),
  };
}

// The known test patient: make sure they have an upcoming appointment, and
// give them a fresh voice thread (history, pending action and freeze reset)
// so one test never inherits another's conversation.
async function prepareKnownPatient(practiceId: string): Promise<{ ok: true } | Fail> {
  const ctx = systemPracticeContext(practiceId);
  const upcoming = await listCalendarDataForContext(ctx, {
    from: new Date(),
    to: new Date(Date.now() + 60 * 86_400_000),
  });
  const hasOne =
    upcoming.ok && upcoming.appointments.some((a) => a.patientPhone === KNOWN_LAB_PHONE && a.status !== "cancelled");
  if (!hasOne) {
    const [vt] = await db1
      .select({ id: visitTypes.id })
      .from(visitTypes)
      .where(and(eq(visitTypes.practiceId, practiceId), eq(visitTypes.active, true)))
      .limit(1);
    const [doc] = await db1
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.practiceId, practiceId), eq(members.role, "physician")))
      .limit(1);
    if (!vt || !doc) return { ok: false, message: "Cabinetul de test nu are medici sau tipuri de vizită." };
    let booked = false;
    for (const startsAt of knownPatientSlots(new Date())) {
      const res = await bookAppointmentForContext(ctx, {
        visitTypeId: vt.id,
        physicianId: doc.id,
        startsAt,
        patient: { name: KNOWN_LAB_NAME, phone: KNOWN_LAB_PHONE, whenUnsure: "create" },
        channel: "staff",
      });
      if (res.ok) {
        booked = true;
        break;
      }
    }
    if (!booked) return { ok: false, message: "Nu am găsit o oră liberă pentru pacientul de test." };
  }
  await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.write", resourceTable: "tier2.conversations" },
    (tx) =>
      tx.execute(sql`
        update tier2.conversations
           set messages = '[]'::jsonb, state = '{}'::jsonb, last_message_at = now()
         where practice_id = ${practiceId} and patient_phone = ${KNOWN_LAB_PHONE} and channel = 'voice'
      `),
  );
  return { ok: true };
}

export type LabAppointment = {
  id: string;
  startsAt: string;
  status: string;
  rescheduled: boolean;
  channel: string;
  physician: string;
  visitType: string;
  patient: string;
  known: boolean;
};

// Configurare recepție → Programări: the test cabinet's calendar, last 7 days
// to 60 days ahead, cancelled ones included (they are counted, not drawn, in
// the real calendar).
export async function labAppointments(): Promise<
  { ok: true; appointments: LabAppointment[]; cancelled: { id: string; startsAt: string }[] } | Fail
> {
  if (!(await requireReception())) return FORBIDDEN;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  const res = await listCalendarDataForContext(systemPracticeContext(practiceId), {
    from: new Date(Date.now() - 7 * 86_400_000),
    to: new Date(Date.now() + 60 * 86_400_000),
  });
  if (!res.ok) return { ok: false, message: res.error.message };
  return {
    ok: true,
    appointments: res.appointments
      .map((a) => ({
        id: a.id,
        startsAt: a.startsAt,
        status: a.status,
        rescheduled: a.rescheduled,
        channel: a.channel,
        physician: a.physician.name,
        visitType: a.visitTypeName,
        patient: a.patientName,
        known: a.patientPhone === KNOWN_LAB_PHONE,
      }))
      .sort((x, y) => x.startsAt.localeCompare(y.startsAt)),
    cancelled: res.cancelled.map((c) => ({ id: c.id, startsAt: c.startsAt })),
  };
}

// "Golește datele de test": every appointment, staged action and reception
// session of the TEST cabinet — nothing else. Patient records stay: the app
// has no right to delete patient rows (record integrity), and new lab calls
// use new numbers anyway.
export async function labReset(): Promise<{ ok: true; appointments: number } | Fail> {
  const actor = await requireReception();
  if (!actor) return FORBIDDEN;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  const removed = await db1.transaction(async (tx) => {
    await tx.delete(stagedAction).where(eq(stagedAction.practiceId, practiceId));
    await tx.delete(receptionSession).where(eq(receptionSession.practiceId, practiceId));
    const rows = await tx
      .delete(appointments)
      .where(eq(appointments.practiceId, practiceId))
      .returning({ id: appointments.id });
    return rows.length;
  });
  return { ok: true, appointments: removed };
}
